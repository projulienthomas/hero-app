-- Equipment and places (docs/adr/0012-equipment-places.md)
--
-- * places: where a user trains (« Maison », « Salle », « Bureau ») and the equipment they have there.
--   equipment holds the keys of movements.equipment (free-exercise-db values: 'dumbbell', 'bands'…),
--   'body only' is never needed. band_levels: how many levels of elastic bands; dumbbell_min_kg and
--   dumbbell_step_kg: the lightest dumbbell and the step between two. The app reads them to pick the
--   variant of each slot and to round the loads it proposes (lib/equipment/), never the database.
-- * sessions.place_id: where a session was done; null for every session before, and for a session
--   started without a place.
-- * slot_alternatives: a variant can carry its own dose and a label. set_count, rep_min / rep_max (seconds
--   for a timed movement, as set_prescriptions), hold_seconds, load_kg (the band level for an elastic
--   movement). Every column null: the variant takes the slot's dose, as before.
-- * save_program_day keeps the rows of the alternatives still listed (their dose, label and reason);
--   before, it deleted and inserted them again. Its signature does not change. Body taken from
--   20261209110000_program_day_superset_and_timed_defaults.sql.
--
-- Account deletion (private.delete_account) needs no change: places cascade from the profile.

-- Places -------------------------------------------------------------------------------------------
create table public.places (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  equipment text[] not null default '{}' check (cardinality(equipment) <= 50),
  band_levels smallint check (band_levels between 1 and 20),
  dumbbell_min_kg numeric check (dumbbell_min_kg > 0 and dumbbell_min_kg <= 200),
  dumbbell_step_kg numeric check (dumbbell_step_kg > 0 and dumbbell_step_kg <= 50),
  position integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

comment on table public.places is
  'Where a user trains and the equipment they have there (ADR-0012). Read by the app to pick each slot''s variant.';
comment on column public.places.equipment is
  'Keys of movements.equipment available at this place.';

create index places_owner_idx on public.places (owner_id);
-- The key an import matches on, as plan names
create unique index places_owner_name_idx on public.places (owner_id, lower(trim(name)));

create trigger set_updated_at before update on public.places
  for each row execute function private.set_updated_at();

alter table public.sessions
  add column place_id uuid references public.places (id) on delete set null;

comment on column public.sessions.place_id is 'Where the session was done; null: not said.';

create index sessions_place_idx on public.sessions (place_id);

-- A session is only done at a place of its own user. Security invoker: the place is read through row
-- level security, so it must be the caller's.
create function private.check_place_link()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.place_id is not null
     and (tg_op = 'INSERT' or new.place_id is distinct from old.place_id)
     and not exists (select 1 from public.places p
                     where p.id = new.place_id and p.owner_id = new.owner_id) then
    raise exception 'Unknown place' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_place_link before insert or update of place_id on public.sessions
  for each row execute function private.check_place_link();

revoke execute on function private.check_place_link() from public, anon, authenticated;

alter table public.places enable row level security;

create policy places_select_own on public.places for select to authenticated
  using (owner_id = (select auth.uid()));
create policy places_insert_own on public.places for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy places_update_own on public.places for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy places_delete_own on public.places for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Variants with their own dose ---------------------------------------------------------------------
alter table public.slot_alternatives
  add column label text check (length(trim(label)) between 1 and 60),
  add column set_count smallint check (set_count between 1 and 20),
  add column rep_min integer check (rep_min between 1 and 86400),
  add column rep_max integer check (rep_max between 1 and 86400),
  add column hold_seconds integer check (hold_seconds between 1 and 3600),
  add column load_kg numeric check (load_kg between 0 and 1000),
  add constraint slot_alternatives_rep_range check (rep_min is null or rep_max is null or rep_min <= rep_max);

comment on column public.slot_alternatives.set_count is
  'The variant''s own number of sets; null with the other dose columns: the slot''s dose.';
comment on column public.slot_alternatives.load_kg is
  'The variant''s load in kg, or its band level for an elastic movement.';

create or replace function public.save_program_day(p_day_id uuid, p_slots jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_slot_id uuid;
  v_timed boolean;
  r record;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_slots is null or jsonb_typeof(p_slots) <> 'array' then
    raise exception 'Slots must be an array' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.program_days d join public.programs p on p.id = d.program_id
    where d.id = p_day_id and p.owner_id = v_uid
  ) then
    raise exception 'Program day not found' using errcode = 'P0002';
  end if;

  delete from public.slots
  where program_day_id = p_day_id
    and id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_slots) e
                   where jsonb_typeof(e -> 'id') = 'string');

  for r in select x.e, x.ord from jsonb_array_elements(p_slots) with ordinality as x(e, ord) loop
    v_slot_id := (r.e ->> 'id')::uuid;
    if v_slot_id is not null then
      update public.slots
      set position = r.ord, movement_id = (r.e ->> 'movement_id')::uuid
      where id = v_slot_id and program_day_id = p_day_id;
      if not found then
        raise exception 'Slot % not found in this day', v_slot_id using errcode = 'P0002';
      end if;
    else
      insert into public.slots (program_day_id, position, movement_id)
      values (p_day_id, r.ord, (r.e ->> 'movement_id')::uuid)
      returning id into v_slot_id;
      -- 8-12 reps, or 30-45 seconds for a timed movement
      select m.measure = 'duration' into v_timed
      from public.movements m where m.id = (r.e ->> 'movement_id')::uuid;
      insert into public.set_prescriptions (slot_id, position, rep_min, rep_max, load_rule)
      select v_slot_id, g,
             case when v_timed then 30 else 8 end,
             case when v_timed then 45 else 12 end,
             case when g = 1 then 'none'::public.load_rule else 'same' end
      from generate_series(1, 3) g;
    end if;

    -- The alternatives still listed keep their row (dose, label, reason) and take their new position;
    -- the others go. A movement listed twice keeps its first position.
    delete from public.slot_alternatives sa
    where sa.slot_id = v_slot_id
      and (sa.movement_id = (r.e ->> 'movement_id')::uuid
           or sa.movement_id not in (
             select a.value::uuid
             from jsonb_array_elements_text(coalesce(r.e -> 'alternative_ids', '[]'::jsonb)) a(value)));
    insert into public.slot_alternatives (slot_id, movement_id, position)
    select v_slot_id, a.movement_id, min(a.ord)
    from (select x.value::uuid as movement_id, x.ord
          from jsonb_array_elements_text(coalesce(r.e -> 'alternative_ids', '[]'::jsonb))
               with ordinality as x(value, ord)) a
    where a.movement_id <> (r.e ->> 'movement_id')::uuid
    group by a.movement_id
    on conflict (slot_id, movement_id) do update set position = excluded.position;
  end loop;

  -- A superset needs two slots: a partner left alone by a removed slot leaves its group
  update public.slots s
  set superset_group = null
  where s.program_day_id = p_day_id
    and s.superset_group is not null
    and (select count(*) from public.slots o
         where o.program_day_id = p_day_id and o.superset_group = s.superset_group) = 1;

  return p_day_id;
end;
$$;
