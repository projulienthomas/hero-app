-- Journal (docs/adr/0003-journal-indicators.md)
--
-- * indicators: what a user chooses to note, defined by them. Typed columns per kind: a bounded whole
--   scale, a free number with a unit, yes / no, or one choice among a list.
-- * indicator_entries: one value per indicator and per calendar day. entry_date is the user's local
--   day, sent by the app as 'yyyy-MM-dd' and never derived from a UTC timestamp. A weekly indicator
--   is noted on the Monday of its week.
-- * The app upserts on (indicator_id, entry_date); clearing a value deletes the row.

create type public.indicator_kind as enum ('scale', 'number', 'yes_no', 'choice');
create type public.indicator_cadence as enum ('daily', 'weekly');

create table public.indicators (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  kind public.indicator_kind not null,
  min_value numeric,
  max_value numeric,
  unit text check (length(unit) between 1 and 12),
  choices text[] not null default '{}',
  group_name text check (length(group_name) between 1 and 40),
  cadence public.indicator_cadence not null default 'daily',
  -- null: neither direction is better (the trend is not colored)
  lower_is_better boolean,
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint indicators_kind_shape check (
    case kind
      -- Whole bounds, at most 21 steps: the scale is entered as one row of values
      when 'scale' then
        min_value is not null and max_value is not null
        and min_value = trunc(min_value) and max_value = trunc(max_value)
        and max_value > min_value and max_value - min_value <= 20
        and unit is null and cardinality(choices) = 0
      when 'number' then
        cardinality(choices) = 0
        and (min_value is null or max_value is null or max_value > min_value)
      when 'yes_no' then
        min_value is null and max_value is null and unit is null and cardinality(choices) = 0
      when 'choice' then
        min_value is null and max_value is null and unit is null and lower_is_better is null
        and cardinality(choices) between 2 and 12
        and array_position(choices, null) is null and array_position(choices, '') is null
    end
  )
);

comment on table public.indicators is
  'What a user notes in their journal, defined by them (ADR-0003). archived_at: no longer entered, history kept.';

create index indicators_owner_idx on public.indicators (owner_id);
-- Entries are exported by indicator name: one name per user, archived indicators included
create unique index indicators_owner_name_idx on public.indicators (owner_id, lower(trim(name)));

create table public.indicator_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  indicator_id uuid not null references public.indicators (id) on delete cascade,
  entry_date date not null,
  -- scale, number, and yes_no as 0 / 1
  value_number numeric,
  -- choice
  value_text text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (indicator_id, entry_date),
  constraint indicator_entries_one_value check ((value_number is null) <> (value_text is null))
);

comment on table public.indicator_entries is
  'One value per indicator and calendar day (the user''s local day; the Monday of the week for a weekly indicator).';

create index indicator_entries_owner_date_idx on public.indicator_entries (owner_id, entry_date);

create trigger set_updated_at before update on public.indicators
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.indicator_entries
  for each row execute function private.set_updated_at();

-- A value must fit its indicator as it is defined when the value is written. Entries written before
-- an indicator was edited (other bounds, a removed choice) are kept as they are.
-- Security invoker: the indicator is read through row level security, so it must be the caller's.
create function private.check_indicator_entry()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_indicator public.indicators;
begin
  select * into v_indicator from public.indicators where id = new.indicator_id;
  if not found then
    raise exception 'Unknown indicator' using errcode = '23514';
  end if;
  if new.owner_id <> v_indicator.owner_id then
    raise exception 'An entry belongs to the owner of its indicator' using errcode = '23514';
  end if;

  -- The server only knows the UTC day: the user's local day is at most one day ahead of it
  if new.entry_date > (timezone('utc', now()))::date + 1 then
    raise exception 'An entry cannot be in the future' using errcode = '23514';
  end if;
  if v_indicator.cadence = 'weekly' and extract(isodow from new.entry_date) <> 1 then
    raise exception 'A weekly indicator is noted on the Monday of its week' using errcode = '23514';
  end if;

  if v_indicator.kind = 'choice' then
    if new.value_text is null or not (new.value_text = any (v_indicator.choices)) then
      raise exception 'The value is not one of the choices of the indicator' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.value_number is null then
    raise exception 'The indicator takes a number' using errcode = '23514';
  end if;
  if v_indicator.kind = 'yes_no' and new.value_number not in (0, 1) then
    raise exception 'A yes / no value is 0 or 1' using errcode = '23514';
  end if;
  if v_indicator.kind = 'scale' and new.value_number <> trunc(new.value_number) then
    raise exception 'A scale value is a whole number' using errcode = '23514';
  end if;
  if new.value_number < v_indicator.min_value or new.value_number > v_indicator.max_value then
    raise exception 'The value is outside the bounds of the indicator' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_indicator_entry() from public, anon, authenticated;

create trigger check_indicator_entry before insert or update on public.indicator_entries
  for each row execute function private.check_indicator_entry();

-- Row level security -------------------------------------------------------------------------------
alter table public.indicators enable row level security;
create policy indicators_select_own on public.indicators for select to authenticated
  using (owner_id = (select auth.uid()));
create policy indicators_insert_own on public.indicators for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy indicators_update_own on public.indicators for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy indicators_delete_own on public.indicators for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.indicator_entries enable row level security;
create policy indicator_entries_select_own on public.indicator_entries for select to authenticated
  using (owner_id = (select auth.uid()));
create policy indicator_entries_insert_own on public.indicator_entries for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.indicators i
                where i.id = indicator_id and i.owner_id = (select auth.uid()))
  );
create policy indicator_entries_update_own on public.indicator_entries for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.indicators i
                where i.id = indicator_id and i.owner_id = (select auth.uid()))
  );
create policy indicator_entries_delete_own on public.indicator_entries for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.indicators, public.indicator_entries from anon;
grant select, insert, update, delete on public.indicators, public.indicator_entries to authenticated;
