-- Program days: two fixes of save_program_day, and the data they leave behind.
-- * A superset needs two slots. Removing a slot from a day no longer leaves its partner alone in its
--   superset_group: the partner gets superset_group = null, the rule save_slot already applies.
-- * A slot added to a day gets 3 working sets of 8-12 reps, or of 30-45 seconds when its movement is
--   timed (movements.measure = 'duration': a set's rep range is then a range of seconds). Before, a
--   timed movement got 8-12, read as 8 to 12 seconds.
-- Data: every slot alone in its superset group gets null; a timed slot whose sets are still exactly the
-- untouched default (3 sets of 8-12, nothing else set) gets the new default. Other prescriptions are
-- the user's and are kept. Safe to run again.
-- The signature of save_program_day does not change. Body taken from 20261015120000_programs_as_data.sql.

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

    delete from public.slot_alternatives where slot_id = v_slot_id;
    insert into public.slot_alternatives (slot_id, movement_id, position)
    select v_slot_id, a.value::uuid, a.ord
    from jsonb_array_elements_text(coalesce(r.e -> 'alternative_ids', '[]'::jsonb)) with ordinality as a(value, ord)
    where a.value::uuid <> (r.e ->> 'movement_id')::uuid
    on conflict do nothing;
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

-- Data: slots alone in their superset group
update public.slots s
set superset_group = null
where s.superset_group is not null
  and not exists (select 1 from public.slots o
                  where o.program_day_id = s.program_day_id
                    and o.superset_group = s.superset_group
                    and o.id <> s.id);

-- Data: timed slots still on the untouched 3 × 8-12 default. Every column compared can be null
-- (rep_min, rep_max, load_value, rest_seconds, label): each test is null-safe, so a set whose bounds
-- are null is not the default and its slot is left alone. supabase/tests/program_day.sql runs this
-- same statement on fixtures.
update public.set_prescriptions p
set rep_min = 30, rep_max = 45
where p.slot_id in (
  select s.id
  from public.slots s
  join public.movements m on m.id = s.movement_id
  where m.measure = 'duration'
    and (select count(*) from public.set_prescriptions x where x.slot_id = s.id) = 3
    and not exists (
      select 1 from public.set_prescriptions x
      where x.slot_id = s.id
        and not (x.position between 1 and 3
                 and x.rep_min is not distinct from 8 and x.rep_max is not distinct from 12
                 and x.load_value is null and x.rest_seconds is null and x.label is null
                 and x.load_rule is not distinct from
                     case when x.position = 1 then 'none'::public.load_rule
                          else 'same'::public.load_rule end))
);
