-- Pathways (docs/adr/0004-pathways.md)
--
-- * pathways: an ordered series of stages a user follows over weeks or months. A user can follow
--   several at once; the first by position is the main one.
-- * pathway_stages: one stage, with an indicative length (never read to decide anything), a note,
--   the program days to do while it is current (pathway_stage_days) and its criteria.
-- * pathway_criterion_groups: "at least min_met of these criteria", inside one stage.
-- * pathway_criteria: one typed rule per row. role 'advance': a condition to move on; role 'watch':
--   the same mechanics, raising an alert or proposing to step back. Every parameter the app reads
--   is a constrained column: no JSON document.
-- * pathway_transitions: the dated history, the only source of the current stage (the last one by
--   effective_on, then created_at). There is no current_stage_id column that could disagree with it.
--
-- Criteria are evaluated in the app (lib/pathway/), never here: the database only keeps them
-- coherent. A proposal is never stored; only a transition the user confirmed is. Days
-- (effective_on, confirmed_on, baseline_*) are the user's local calendar days, as entry_date.
-- Writes that span several tables go through save_pathway; a transition, its undo and the
-- confirmation of a manual criterion are plain writes on one table.

create type public.criterion_role as enum ('advance', 'watch');
create type public.criterion_kind as enum ('indicator', 'sessions', 'min_days', 'manual');
create type public.criterion_aggregate as enum ('average', 'sum', 'min', 'max', 'matching_days');
create type public.criterion_comparator as enum ('lte', 'gte');
create type public.criterion_reference as enum ('value', 'baseline');
create type public.session_measure as enum ('sessions', 'active_days', 'adherence');
create type public.watch_action as enum ('alert', 'retreat');
create type public.transition_kind as enum ('start', 'advance', 'retreat', 'jump', 'finish');

-- Pathways -----------------------------------------------------------------------------------------
create table public.pathways (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  note text check (length(note) <= 4000),
  position integer not null default 0,
  -- A period the criteria with reference 'baseline' compare to
  baseline_from date,
  baseline_to date,
  archived_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint pathways_baseline_shape check (
    (baseline_from is null) = (baseline_to is null)
    and (baseline_to is null or baseline_to >= baseline_from)
  )
);

comment on table public.pathways is
  'A series of stages a user follows (ADR-0004). The first by position is the main one.';

create index pathways_owner_idx on public.pathways (owner_id);
-- The key an import matches on, as indicator names
create unique index pathways_owner_name_idx on public.pathways (owner_id, lower(trim(name)));

create table public.pathway_stages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  pathway_id uuid not null references public.pathways (id) on delete cascade,
  position integer not null,
  name text not null check (length(trim(name)) between 1 and 60),
  -- Indicative length in days: shown, never read to decide a transition
  expected_days smallint check (expected_days between 1 and 730),
  note text check (length(note) <= 4000),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index pathway_stages_owner_idx on public.pathway_stages (owner_id);
create unique index pathway_stages_name_idx on public.pathway_stages (pathway_id, lower(trim(name)));

-- The program days to do while a stage is current. A program day linked to at least one stage is
-- only expected while one of them is current; a day linked to none is always expected.
create table public.pathway_stage_days (
  stage_id uuid not null references public.pathway_stages (id) on delete cascade,
  program_day_id uuid not null references public.program_days (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (stage_id, program_day_id)
);

create index pathway_stage_days_owner_idx on public.pathway_stage_days (owner_id);
create index pathway_stage_days_day_idx on public.pathway_stage_days (program_day_id);

-- "At least min_met of these criteria": a group of advance criteria of one stage. A stage can be
-- passed when each of its criteria outside a group is met and each of its groups is.
create table public.pathway_criterion_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  stage_id uuid not null references public.pathway_stages (id) on delete cascade,
  position integer not null default 0,
  label text check (length(trim(label)) between 1 and 200),
  min_met smallint not null check (min_met between 1 and 50),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index pathway_criterion_groups_owner_idx on public.pathway_criterion_groups (owner_id);
create index pathway_criterion_groups_stage_idx on public.pathway_criterion_groups (stage_id);

create table public.pathway_criteria (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  pathway_id uuid not null references public.pathways (id) on delete cascade,
  -- null: a watch rule for every stage of the pathway
  stage_id uuid references public.pathway_stages (id) on delete cascade,
  group_id uuid references public.pathway_criterion_groups (id) on delete cascade,
  role public.criterion_role not null,
  kind public.criterion_kind not null,
  position integer not null default 0,
  -- The user's words: required for a manual criterion, the message of a watch rule
  label text check (length(trim(label)) between 1 and 200),
  indicator_id uuid references public.indicators (id) on delete cascade,
  aggregate public.criterion_aggregate,
  comparator public.criterion_comparator,
  -- The value compared; for adherence, a percentage from 1 to 100
  threshold numeric,
  -- baseline: (average of the window) - (average of the pathway's baseline period) is compared
  reference public.criterion_reference not null default 'value',
  -- A sliding window ending today, cut at the day the stage was entered
  window_days smallint check (window_days between 1 and 180),
  count_min smallint check (count_min between 1 and 730),
  count_max smallint check (count_max between 0 and 180),
  -- Fewer values than this in the window: the criterion cannot be evaluated yet
  min_entries smallint check (min_entries between 1 and 180),
  -- null: every program day linked to the stage
  program_day_id uuid references public.program_days (id) on delete cascade,
  session_measure public.session_measure,
  watch_action public.watch_action,
  -- Set by the user for a manual advance criterion, never by the app on its own
  confirmed_on date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  -- `is not null` in each branch: a check that evaluates to null would let the row through
  constraint pathway_criteria_role check (
    case role
      when 'advance' then stage_id is not null and watch_action is null
      when 'watch' then
        watch_action is not null and kind <> 'min_days' and group_id is null and confirmed_on is null
    end
  ),
  constraint pathway_criteria_shape check (
    case kind
      when 'indicator' then
        indicator_id is not null and aggregate is not null and comparator is not null
        and threshold is not null and window_days is not null
        and min_entries is not null and min_entries <= window_days
        and program_day_id is null and session_measure is null and confirmed_on is null
        and (reference = 'value' or aggregate = 'average')
        and case when aggregate = 'matching_days'
              then (count_min is not null or count_max is not null)
                   and (count_min is null or count_max is null or count_max >= count_min)
              else count_min is null and count_max is null
            end
      when 'sessions' then
        session_measure is not null and indicator_id is null and aggregate is null
        and comparator is null and reference = 'value' and count_max is null
        and min_entries is null and confirmed_on is null
        and case session_measure
              when 'adherence' then
                threshold is not null and threshold between 1 and 100
                and window_days is not null and count_min is null
              else count_min is not null and threshold is null
            end
      when 'min_days' then
        count_min is not null and indicator_id is null and aggregate is null and comparator is null
        and threshold is null and reference = 'value' and window_days is null and count_max is null
        and min_entries is null and program_day_id is null and session_measure is null
        and confirmed_on is null
      when 'manual' then
        label is not null and indicator_id is null and aggregate is null and comparator is null
        and threshold is null and reference = 'value' and window_days is null and count_min is null
        and count_max is null and min_entries is null and program_day_id is null
        and session_measure is null
    end
  )
);

comment on table public.pathway_criteria is
  'A typed rule of a pathway (ADR-0004): advance criteria and watch rules. Evaluated in the app.';
comment on column public.pathway_criteria.group_id is
  'An advance criterion counted in an "at least min_met of n" group of its stage.';

create index pathway_criteria_owner_idx on public.pathway_criteria (owner_id);
create index pathway_criteria_pathway_idx on public.pathway_criteria (pathway_id);
create index pathway_criteria_stage_idx on public.pathway_criteria (stage_id);
create index pathway_criteria_group_idx on public.pathway_criteria (group_id);
create index pathway_criteria_indicator_idx on public.pathway_criteria (indicator_id);
create index pathway_criteria_program_day_idx on public.pathway_criteria (program_day_id);

create table public.pathway_transitions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  pathway_id uuid not null references public.pathways (id) on delete cascade,
  from_stage_id uuid references public.pathway_stages (id) on delete set null,
  -- null for 'finish', or once the stage was deleted (its name stays in to_stage_name)
  to_stage_id uuid references public.pathway_stages (id) on delete set null,
  to_stage_name text check (length(to_stage_name) <= 60),
  kind public.transition_kind not null,
  -- The user's local calendar day, sent by the app
  effective_on date not null,
  -- Whether the app had proposed it
  proposed boolean not null default false,
  -- The criteria as they read when the transition was confirmed: shown, never read again
  reason text check (length(reason) <= 2000),
  note text check (length(note) <= 500),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

comment on table public.pathway_transitions is
  'Dated changes of stage, confirmed by the user. The current stage is to_stage_id of the last one.';

create index pathway_transitions_owner_idx on public.pathway_transitions (owner_id);
create index pathway_transitions_order_idx on public.pathway_transitions (pathway_id, effective_on, created_at);
create index pathway_transitions_from_idx on public.pathway_transitions (from_stage_id);
create index pathway_transitions_to_idx on public.pathway_transitions (to_stage_id);

create trigger set_updated_at before update on public.pathways
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.pathway_stages
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.pathway_criterion_groups
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.pathway_criteria
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.pathway_transitions
  for each row execute function private.set_updated_at();

-- Coherence across rows --------------------------------------------------------------------------
-- Security invoker: what they read goes through row level security, so it must be the caller's.

create function private.check_pathway_stage()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.pathways p
                 where p.id = new.pathway_id and p.owner_id = new.owner_id) then
    raise exception 'A stage belongs to the owner of its pathway' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_pathway_stage before insert or update on public.pathway_stages
  for each row execute function private.check_pathway_stage();

create function private.check_pathway_stage_day()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.pathway_stages s
                 where s.id = new.stage_id and s.owner_id = new.owner_id) then
    raise exception 'Unknown stage' using errcode = '23514';
  end if;
  if not exists (select 1 from public.program_days d join public.programs p on p.id = d.program_id
                 where d.id = new.program_day_id and p.owner_id = new.owner_id) then
    raise exception 'Unknown program day' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_pathway_stage_day before insert or update on public.pathway_stage_days
  for each row execute function private.check_pathway_stage_day();

create function private.check_pathway_criterion_group()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.pathway_stages s
                 where s.id = new.stage_id and s.owner_id = new.owner_id) then
    raise exception 'Unknown stage' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_pathway_criterion_group before insert or update on public.pathway_criterion_groups
  for each row execute function private.check_pathway_criterion_group();

create function private.check_pathway_criterion()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_pathway public.pathways;
  v_kind public.indicator_kind;
begin
  select * into v_pathway from public.pathways where id = new.pathway_id;
  if not found or v_pathway.owner_id <> new.owner_id then
    raise exception 'A criterion belongs to the owner of its pathway' using errcode = '23514';
  end if;
  if new.stage_id is not null and not exists (
    select 1 from public.pathway_stages s where s.id = new.stage_id and s.pathway_id = new.pathway_id
  ) then
    raise exception 'The stage is not one of the pathway' using errcode = '23514';
  end if;
  if new.group_id is not null and not exists (
    select 1 from public.pathway_criterion_groups g where g.id = new.group_id and g.stage_id = new.stage_id
  ) then
    raise exception 'The group is not one of the stage' using errcode = '23514';
  end if;
  if new.indicator_id is not null then
    select kind into v_kind from public.indicators
    where id = new.indicator_id and owner_id = new.owner_id;
    if not found then
      raise exception 'Unknown indicator' using errcode = '23514';
    end if;
    -- No threshold on a text
    if v_kind = 'choice' then
      raise exception 'A criterion cannot read an indicator of kind choice' using errcode = '23514';
    end if;
  end if;
  if new.program_day_id is not null and not exists (
    select 1 from public.program_days d join public.programs p on p.id = d.program_id
    where d.id = new.program_day_id and p.owner_id = new.owner_id
  ) then
    raise exception 'Unknown program day' using errcode = '23514';
  end if;
  if new.reference = 'baseline' and v_pathway.baseline_from is null then
    raise exception 'A criterion compared to the baseline needs the pathway to have one'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_pathway_criterion before insert or update on public.pathway_criteria
  for each row execute function private.check_pathway_criterion();

-- A transition goes to a stage of its pathway (none for 'finish'), is never dated before the one it
-- follows, and never in the future. The stage's name is kept with it.
create function private.check_pathway_transition()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_name text;
  v_last date;
begin
  -- A stage deleted (or its whole pathway): its transitions only lose the link, their name stays
  if tg_op = 'UPDATE' and new.pathway_id = old.pathway_id and new.kind = old.kind
     and new.effective_on = old.effective_on
     and (new.to_stage_id is null or new.to_stage_id is not distinct from old.to_stage_id)
     and (new.from_stage_id is null or new.from_stage_id is not distinct from old.from_stage_id) then
    return new;
  end if;
  if not exists (select 1 from public.pathways p
                 where p.id = new.pathway_id and p.owner_id = new.owner_id) then
    raise exception 'A transition belongs to the owner of its pathway' using errcode = '23514';
  end if;
  if new.kind = 'finish' then
    if new.to_stage_id is not null then
      raise exception 'A finish has no stage to go to' using errcode = '23514';
    end if;
  elsif tg_op = 'INSERT' or new.to_stage_id is distinct from old.to_stage_id then
    select name into v_name from public.pathway_stages
    where id = new.to_stage_id and pathway_id = new.pathway_id;
    if not found then
      raise exception 'The stage is not one of the pathway' using errcode = '23514';
    end if;
    new.to_stage_name := v_name;
  end if;
  if new.from_stage_id is not null and (tg_op = 'INSERT' or new.from_stage_id is distinct from old.from_stage_id)
     and not exists (select 1 from public.pathway_stages s
                     where s.id = new.from_stage_id and s.pathway_id = new.pathway_id) then
    raise exception 'The stage is not one of the pathway' using errcode = '23514';
  end if;

  -- The server only knows the UTC day: the user's local day is at most one day ahead of it
  if new.effective_on > (timezone('utc', now()))::date + 1 then
    raise exception 'A transition cannot be in the future' using errcode = '23514';
  end if;
  select max(t.effective_on) into v_last from public.pathway_transitions t
  where t.pathway_id = new.pathway_id and t.id <> new.id;
  if v_last is not null and new.effective_on < v_last then
    raise exception 'A transition cannot be dated before the previous one' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_pathway_transition before insert or update on public.pathway_transitions
  for each row execute function private.check_pathway_transition();

revoke execute on function private.check_pathway_stage(), private.check_pathway_stage_day(),
  private.check_pathway_criterion_group(), private.check_pathway_criterion(),
  private.check_pathway_transition() from public, anon, authenticated;

-- Row level security -------------------------------------------------------------------------------
alter table public.pathways enable row level security;
create policy pathways_select_own on public.pathways for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathways_insert_own on public.pathways for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy pathways_update_own on public.pathways for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy pathways_delete_own on public.pathways for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.pathway_stages enable row level security;
create policy pathway_stages_select_own on public.pathway_stages for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathway_stages_insert_own on public.pathway_stages for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_stages_update_own on public.pathway_stages for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_stages_delete_own on public.pathway_stages for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.pathway_stage_days enable row level security;
create policy pathway_stage_days_select_own on public.pathway_stage_days for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathway_stage_days_insert_own on public.pathway_stage_days for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathway_stages s
                where s.id = stage_id and s.owner_id = (select auth.uid()))
    and private.owns_program_day(program_day_id)
  );
create policy pathway_stage_days_update_own on public.pathway_stage_days for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathway_stages s
                where s.id = stage_id and s.owner_id = (select auth.uid()))
    and private.owns_program_day(program_day_id)
  );
create policy pathway_stage_days_delete_own on public.pathway_stage_days for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.pathway_criterion_groups enable row level security;
create policy pathway_criterion_groups_select_own on public.pathway_criterion_groups for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathway_criterion_groups_insert_own on public.pathway_criterion_groups for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathway_stages s
                where s.id = stage_id and s.owner_id = (select auth.uid()))
  );
create policy pathway_criterion_groups_update_own on public.pathway_criterion_groups for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathway_stages s
                where s.id = stage_id and s.owner_id = (select auth.uid()))
  );
create policy pathway_criterion_groups_delete_own on public.pathway_criterion_groups for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.pathway_criteria enable row level security;
create policy pathway_criteria_select_own on public.pathway_criteria for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathway_criteria_insert_own on public.pathway_criteria for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_criteria_update_own on public.pathway_criteria for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_criteria_delete_own on public.pathway_criteria for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.pathway_transitions enable row level security;
create policy pathway_transitions_select_own on public.pathway_transitions for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathway_transitions_insert_own on public.pathway_transitions for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_transitions_update_own on public.pathway_transitions for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_transitions_delete_own on public.pathway_transitions for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.pathways, public.pathway_stages, public.pathway_stage_days,
  public.pathway_criterion_groups, public.pathway_criteria, public.pathway_transitions from anon;
grant select, insert, update, delete on public.pathways, public.pathway_stages,
  public.pathway_stage_days, public.pathway_criterion_groups, public.pathway_criteria,
  public.pathway_transitions to authenticated;

-- save_pathway ------------------------------------------------------------------------------------
-- Writes a pathway, its stages, their program days, groups and criteria in one transaction, from a
-- document the app sends (a transport, like p_slots: nothing keeps it). Every stage, group and
-- criterion carries the id the app generated, so sending the same document twice changes nothing.
-- Stages, groups and criteria missing from the document are deleted; the current stage cannot be.
-- Transitions are not touched. A manual criterion whose words change must be confirmed again.
--
-- p_pathway:
-- { "name", "note", "position", "baseline_from", "baseline_to",
--   "stages": [ { "id", "name", "expected_days", "note", "program_day_ids": [uuid],
--                 "groups": [ { "id", "label", "min_met" } ],
--                 "criteria": [ { "id", "role", "kind", "group_id", "label", "indicator_id",
--                                 "aggregate", "comparator", "threshold", "reference",
--                                 "window_days", "count_min", "count_max", "min_entries",
--                                 "program_day_id", "session_measure", "watch_action" } ] } ],
--   "watch": [ criteria of every stage, role 'watch' ] }
-- Security invoker: row level security applies to every write.
-- An array of the document, or an empty one when it is missing or null
create function private.json_array(p_value jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end;
$$;

create function public.save_pathway(p_id uuid, p_pathway jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_stages jsonb;
  v_watch jsonb;
  v_current uuid;
  v_kind public.transition_kind;
  v_stage_ids uuid[];
  v_group_ids uuid[];
  v_criterion_ids uuid[];
  r_stage record;
  r_group record;
  r_criterion record;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_id is null or p_pathway is null or jsonb_typeof(p_pathway) <> 'object'
     or coalesce(jsonb_typeof(p_pathway -> 'stages'), 'null') not in ('array', 'null')
     or coalesce(jsonb_typeof(p_pathway -> 'watch'), 'null') not in ('array', 'null') then
    raise exception 'A pathway is an object with arrays "stages" and "watch"' using errcode = '22023';
  end if;
  v_stages := private.json_array(p_pathway -> 'stages');
  v_watch := private.json_array(p_pathway -> 'watch');
  if exists (select 1 from jsonb_array_elements(v_stages) s
             where jsonb_typeof(s -> 'id') <> 'string'
                or exists (select 1 from jsonb_array_elements(private.json_array(s -> 'groups')) x
                           where jsonb_typeof(x -> 'id') <> 'string')
                or exists (select 1 from jsonb_array_elements(private.json_array(s -> 'criteria')) x
                           where jsonb_typeof(x -> 'id') <> 'string'))
     or exists (select 1 from jsonb_array_elements(v_watch) x
                where jsonb_typeof(x -> 'id') <> 'string') then
    raise exception 'Every stage, group and criterion needs the "id" the app generated'
      using errcode = '22023';
  end if;

  insert into public.pathways (id, name, note, position, baseline_from, baseline_to)
  values (
    p_id, p_pathway ->> 'name', p_pathway ->> 'note',
    coalesce((p_pathway ->> 'position')::integer,
             (select coalesce(max(position) + 1, 0) from public.pathways where owner_id = v_uid)),
    (p_pathway ->> 'baseline_from')::date, (p_pathway ->> 'baseline_to')::date
  )
  on conflict (id) do update set
    name = excluded.name, note = excluded.note,
    position = coalesce((p_pathway ->> 'position')::integer, public.pathways.position),
    baseline_from = excluded.baseline_from, baseline_to = excluded.baseline_to
  where public.pathways.owner_id = v_uid;
  if not found then
    raise exception 'Pathway not found' using errcode = 'P0002';
  end if;

  select array_agg((s ->> 'id')::uuid) into v_stage_ids
  from jsonb_array_elements(v_stages) s;
  v_stage_ids := coalesce(v_stage_ids, '{}');

  -- The current stage: the one the last transition went to
  select t.to_stage_id, t.kind into v_current, v_kind from public.pathway_transitions t
  where t.pathway_id = p_id order by t.effective_on desc, t.created_at desc limit 1;
  if v_kind is distinct from 'finish' and v_current is not null and not (v_current = any (v_stage_ids)) then
    raise exception 'The current stage cannot be deleted: change stage first' using errcode = 'P0001';
  end if;

  delete from public.pathway_stages where pathway_id = p_id and not (id = any (v_stage_ids));

  for r_stage in select x.s, x.ord from jsonb_array_elements(v_stages)
             with ordinality as x(s, ord) loop
    insert into public.pathway_stages (id, pathway_id, position, name, expected_days, note)
    values ((r_stage.s ->> 'id')::uuid, p_id, r_stage.ord, r_stage.s ->> 'name',
            (r_stage.s ->> 'expected_days')::smallint, r_stage.s ->> 'note')
    on conflict (id) do update set
      position = excluded.position, name = excluded.name,
      expected_days = excluded.expected_days, note = excluded.note
    where public.pathway_stages.pathway_id = p_id;
    if not found then
      raise exception 'Stage % not found in this pathway', r_stage.s ->> 'id' using errcode = 'P0002';
    end if;

    delete from public.pathway_stage_days
    where stage_id = (r_stage.s ->> 'id')::uuid
      and not (program_day_id = any (
        select value::uuid from jsonb_array_elements_text(private.json_array(r_stage.s -> 'program_day_ids'))));
    insert into public.pathway_stage_days (stage_id, program_day_id)
    select (r_stage.s ->> 'id')::uuid, value::uuid
    from jsonb_array_elements_text(private.json_array(r_stage.s -> 'program_day_ids'))
    on conflict do nothing;

    for r_group in select x.e, x.ord from jsonb_array_elements(private.json_array(r_stage.s -> 'groups'))
               with ordinality as x(e, ord) loop
      insert into public.pathway_criterion_groups (id, stage_id, position, label, min_met)
      values ((r_group.e ->> 'id')::uuid, (r_stage.s ->> 'id')::uuid, r_group.ord, r_group.e ->> 'label',
              (r_group.e ->> 'min_met')::smallint)
      on conflict (id) do update set
        stage_id = excluded.stage_id, position = excluded.position,
        label = excluded.label, min_met = excluded.min_met
      where public.pathway_criterion_groups.stage_id = any (v_stage_ids);
      if not found then
        raise exception 'Group % not found in this pathway', r_group.e ->> 'id' using errcode = 'P0002';
      end if;
    end loop;
  end loop;

  -- Criteria of every stage, then the watch rules of the whole pathway
  for r_criterion in
    select x.e, x.ord, (s.s ->> 'id')::uuid as stage_id
    from jsonb_array_elements(v_stages) s(s)
    cross join lateral jsonb_array_elements(private.json_array(s.s -> 'criteria'))
      with ordinality as x(e, ord)
    union all
    select x.e, x.ord, null::uuid
    from jsonb_array_elements(v_watch) with ordinality as x(e, ord)
  loop
    insert into public.pathway_criteria (
      id, pathway_id, stage_id, group_id, role, kind, position, label, indicator_id, aggregate,
      comparator, threshold, reference, window_days, count_min, count_max, min_entries,
      program_day_id, session_measure, watch_action
    ) values (
      (r_criterion.e ->> 'id')::uuid, p_id, r_criterion.stage_id, (r_criterion.e ->> 'group_id')::uuid,
      (r_criterion.e ->> 'role')::public.criterion_role, (r_criterion.e ->> 'kind')::public.criterion_kind, r_criterion.ord,
      r_criterion.e ->> 'label', (r_criterion.e ->> 'indicator_id')::uuid,
      (r_criterion.e ->> 'aggregate')::public.criterion_aggregate,
      (r_criterion.e ->> 'comparator')::public.criterion_comparator, (r_criterion.e ->> 'threshold')::numeric,
      coalesce((r_criterion.e ->> 'reference')::public.criterion_reference, 'value'),
      (r_criterion.e ->> 'window_days')::smallint, (r_criterion.e ->> 'count_min')::smallint,
      (r_criterion.e ->> 'count_max')::smallint, (r_criterion.e ->> 'min_entries')::smallint,
      (r_criterion.e ->> 'program_day_id')::uuid, (r_criterion.e ->> 'session_measure')::public.session_measure,
      (r_criterion.e ->> 'watch_action')::public.watch_action
    )
    on conflict (id) do update set
      stage_id = excluded.stage_id, group_id = excluded.group_id, role = excluded.role,
      kind = excluded.kind, position = excluded.position, label = excluded.label,
      indicator_id = excluded.indicator_id, aggregate = excluded.aggregate,
      comparator = excluded.comparator, threshold = excluded.threshold,
      reference = excluded.reference, window_days = excluded.window_days,
      count_min = excluded.count_min, count_max = excluded.count_max,
      min_entries = excluded.min_entries, program_day_id = excluded.program_day_id,
      session_measure = excluded.session_measure, watch_action = excluded.watch_action,
      -- Kept only for the same manual advance criterion with the same words
      confirmed_on = case
        when excluded.kind = 'manual' and excluded.role = 'advance'
             and public.pathway_criteria.label is not distinct from excluded.label
        then public.pathway_criteria.confirmed_on
      end
    where public.pathway_criteria.pathway_id = p_id;
    if not found then
      raise exception 'Criterion % not found in this pathway', r_criterion.e ->> 'id' using errcode = 'P0002';
    end if;
  end loop;

  select array_agg((x ->> 'id')::uuid) into v_criterion_ids
  from (
    select x from jsonb_array_elements(v_stages) s,
      jsonb_array_elements(private.json_array(s -> 'criteria')) x
    union all
    select x from jsonb_array_elements(v_watch) x
  ) criteria(x);
  delete from public.pathway_criteria
  where pathway_id = p_id and not (id = any (coalesce(v_criterion_ids, '{}')));

  select array_agg((x ->> 'id')::uuid) into v_group_ids
  from jsonb_array_elements(v_stages) s,
    jsonb_array_elements(private.json_array(s -> 'groups')) x;
  delete from public.pathway_criterion_groups
  where stage_id = any (v_stage_ids) and not (id = any (coalesce(v_group_ids, '{}')));

  -- A group must be able to be met: at least min_met criteria in it
  if exists (
    select 1 from public.pathway_criterion_groups g
    where g.stage_id = any (v_stage_ids)
      and g.min_met > (select count(*) from public.pathway_criteria c where c.group_id = g.id)
  ) then
    raise exception 'A group needs at least as many criteria as it requires' using errcode = '22023';
  end if;

  return p_id;
end;
$$;

revoke execute on function private.json_array(jsonb) from public, anon;
grant execute on function private.json_array(jsonb) to authenticated;
revoke execute on function public.save_pathway(uuid, jsonb) from public, anon;
grant execute on function public.save_pathway(uuid, jsonb) to authenticated;
