-- Advanced rules: a rolling reference, days in a row with an end condition, an effort tolerance per
-- slot, indicators asked only on some days, and choices with several boxes.
--
-- * pathway_criteria.reference_days (ADR-0004): a criterion compared to the reference reads the
--   `reference_days` days before its window (before each day for days in a row) instead of the
--   pathway's fixed period. reference_stat: the mean (null, as before) or the median of those values.
--   exclude_indicator_id: a yes / no indicator; a day where it is « oui » is left out of the reference.
-- * criterion_aggregate 'consecutive_days': the condition must hold `count_min` days in a row (each
--   day's value, or its difference with the reference). end_comparator / end_threshold / end_count: a
--   watch rule triggered that way stays triggered until the end condition held end_count days in a
--   row. Without an end condition it holds while the last days in a row still meet the condition.
-- * pathway_criteria.perf_within_tolerance: a performance criterion counts a session only when the
--   feel noted for the exercise stays within the tolerance of its slot.
-- * slots.tolerance: { pain_max 0-10, recovery_minutes 1-1440, next_day boolean, consequence text }, the
--   user's own words; the app shows the consequence when a feel goes past it (principle 7). Written on
--   the slot row by the app, like progression_step.
-- * logged_exercises.feel: two more optional keys, recovered and worse_next_day, booleans.
-- * indicators.ask_after_program_day_id / ask_if_indicator_id: an indicator only asked on the days a
--   session of that program day was done, or when that yes / no indicator is « oui ». Elsewhere it is
--   neither shown nor missing.
-- * indicators.multiple: a choice indicator whose entries hold several of its choices, in
--   indicator_entries.value_choices (value_text stays null).
-- Every new column is nullable or defaults to what the app did before.
--
-- A value added to an enum cannot be used in the transaction that adds it: the checks below compare
-- the enums as text.

alter type public.criterion_aggregate add value if not exists 'consecutive_days';

create type public.reference_statistic as enum ('mean', 'median');

-- Criteria -----------------------------------------------------------------------------------------

alter table public.pathway_criteria
  add column reference_days smallint check (reference_days between 2 and 180),
  add column reference_stat public.reference_statistic,
  add column exclude_indicator_id uuid references public.indicators (id) on delete set null,
  add column end_comparator public.criterion_comparator,
  add column end_threshold numeric,
  add column end_count smallint check (end_count between 1 and 180),
  add column perf_within_tolerance boolean not null default false;

comment on column public.pathway_criteria.reference_days is
  'A criterion compared to the reference: the days read before the window (null: the pathway''s fixed period).';
comment on column public.pathway_criteria.exclude_indicator_id is
  'A yes / no indicator: the days it is « oui » are left out of the reference.';
comment on column public.pathway_criteria.end_count is
  'Days in a row: the end condition must hold end_count days in a row to end a triggered state.';

create index pathway_criteria_exclude_indicator_idx on public.pathway_criteria (exclude_indicator_id);

alter table public.pathway_criteria drop constraint pathway_criteria_shape;
alter table public.pathway_criteria add constraint pathway_criteria_shape check (
  case kind::text
    when 'indicator' then
      indicator_id is not null and aggregate is not null and comparator is not null
      and threshold is not null and window_days is not null
      and min_entries is not null and min_entries <= window_days
      and program_day_id is null and session_measure is null and confirmed_on is null
      and (reference = 'value' or aggregate::text in ('average', 'consecutive_days'))
      and case aggregate::text
            when 'matching_days' then
              (count_min is not null or count_max is not null)
              and (count_min is null or count_max is null or count_max >= count_min)
            when 'consecutive_days' then
              count_min is not null and count_min <= window_days and count_max is null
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
    else true
  end
);

-- A rolling reference, its statistic and its excluded days only with a reference; an end condition
-- only for days in a row, whole; the tolerance only for a performance
alter table public.pathway_criteria add constraint pathway_criteria_advanced check (
  (reference = 'baseline' or (reference_days is null and reference_stat is null
                              and exclude_indicator_id is null))
  and (end_comparator is null) = (end_threshold is null)
  and (end_comparator is null) = (end_count is null)
  and (end_comparator is null or aggregate::text = 'consecutive_days')
  and (not perf_within_tolerance or kind::text = 'performance')
);

-- The excluded days are read from a yes / no indicator of the same owner
create function private.check_pathway_criterion_exclude()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.exclude_indicator_id is not null and not exists (
    select 1 from public.indicators i
    where i.id = new.exclude_indicator_id and i.owner_id = new.owner_id and i.kind = 'yes_no'
  ) then
    raise exception 'The excluded days are read from a yes / no indicator of yours'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_pathway_criterion_exclude() from public, anon, authenticated;

create trigger check_pathway_criterion_exclude before insert or update of exclude_indicator_id, owner_id
  on public.pathway_criteria
  for each row execute function private.check_pathway_criterion_exclude();

-- Slots and feel -----------------------------------------------------------------------------------

-- A tolerance: an object with known keys, each optional and typed; null when nothing is set
create function private.valid_tolerance(p_tolerance jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_tolerance) = 'object'
    and not exists (
      select 1 from jsonb_object_keys(p_tolerance) k
      where k not in ('pain_max', 'recovery_minutes', 'next_day', 'consequence')
    )
    and case coalesce(jsonb_typeof(p_tolerance -> 'pain_max'), 'null')
          when 'number' then (p_tolerance ->> 'pain_max')::numeric between 0 and 10
          when 'null' then true
          else false
        end
    and case coalesce(jsonb_typeof(p_tolerance -> 'recovery_minutes'), 'null')
          when 'number' then (p_tolerance ->> 'recovery_minutes')::numeric between 1 and 1440
          when 'null' then true
          else false
        end
    and coalesce(jsonb_typeof(p_tolerance -> 'next_day'), 'boolean') in ('boolean', 'null')
    and case coalesce(jsonb_typeof(p_tolerance -> 'consequence'), 'null')
          when 'string' then length(p_tolerance ->> 'consequence') <= 500
          when 'null' then true
          else false
        end;
$$;

grant execute on function private.valid_tolerance(jsonb) to authenticated;

alter table public.slots
  add column tolerance jsonb check (tolerance is null or private.valid_tolerance(tolerance));

comment on column public.slots.tolerance is
  'The user''s effort tolerance: pain_max (0-10), recovery_minutes, next_day (not stronger the next day), consequence (shown when a feel goes past it).';

-- A feel: as before, plus recovered and worse_next_day, booleans when given
create or replace function private.valid_feel(p_feel jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_feel) = 'object'
    and case coalesce(jsonb_typeof(p_feel -> 'pain'), 'null')
          when 'number' then (p_feel ->> 'pain')::numeric between 0 and 10
          when 'null' then true
          else false
        end
    and case coalesce(jsonb_typeof(p_feel -> 'note'), 'null')
          when 'string' then length(p_feel ->> 'note') <= 500
          when 'null' then true
          else false
        end
    and coalesce(jsonb_typeof(p_feel -> 'recovered'), 'null') in ('boolean', 'null')
    and coalesce(jsonb_typeof(p_feel -> 'worse_next_day'), 'null') in ('boolean', 'null');
$$;

-- Indicators ---------------------------------------------------------------------------------------

alter table public.indicators
  add column multiple boolean not null default false,
  add column ask_after_program_day_id uuid references public.program_days (id) on delete set null,
  add column ask_if_indicator_id uuid references public.indicators (id) on delete set null,
  add constraint indicators_multiple_shape check (not multiple or kind = 'choice'),
  add constraint indicators_one_condition check (
    num_nonnulls(ask_after_program_day_id, ask_if_indicator_id) <= 1
    and ask_if_indicator_id is distinct from id
  );

comment on column public.indicators.ask_after_program_day_id is
  'Asked only on the days a session of this program day was done.';
comment on column public.indicators.ask_if_indicator_id is
  'Asked only on the days this yes / no indicator is « oui ».';
comment on column public.indicators.multiple is
  'A choice indicator whose entries hold several choices, in indicator_entries.value_choices.';

create index indicators_ask_after_program_day_idx on public.indicators (ask_after_program_day_id);
create index indicators_ask_if_indicator_idx on public.indicators (ask_if_indicator_id);

-- The condition reads one of the owner's program days, or one of their yes / no indicators
create function private.check_indicator_condition()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.ask_after_program_day_id is not null and not exists (
    select 1 from public.program_days d
    join public.programs p on p.id = d.program_id
    where d.id = new.ask_after_program_day_id and p.owner_id = new.owner_id
  ) then
    raise exception 'Unknown program day' using errcode = '23514';
  end if;
  if new.ask_if_indicator_id is not null and not exists (
    select 1 from public.indicators i
    where i.id = new.ask_if_indicator_id and i.owner_id = new.owner_id and i.kind = 'yes_no'
  ) then
    raise exception 'An indicator is asked after a yes / no indicator of yours' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_indicator_condition() from public, anon, authenticated;

create trigger check_indicator_condition
  before insert or update of ask_after_program_day_id, ask_if_indicator_id, owner_id
  on public.indicators
  for each row execute function private.check_indicator_condition();

alter table public.indicator_entries
  add column value_choices text[];

comment on column public.indicator_entries.value_choices is
  'The choices of an entry of a multiple choice indicator; value_text is then null.';

-- As before, with the choices of a multiple choice indicator: at least one, each one of its choices,
-- none twice
create or replace function private.check_indicator_entry()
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

  if v_indicator.kind = 'choice' and v_indicator.multiple then
    if new.value_text is not null or new.value_choices is null
       or cardinality(new.value_choices) = 0
       or not (new.value_choices <@ v_indicator.choices)
       or cardinality(new.value_choices)
          <> (select count(distinct c) from unnest(new.value_choices) c) then
      raise exception 'The values are not choices of the indicator' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.value_choices is not null then
    raise exception 'Only a multiple choice indicator takes several choices' using errcode = '23514';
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

-- save_pathway -------------------------------------------------------------------------------------
-- As before, with the columns of this migration in each criterion:
--   { ..., "reference_days", "reference_stat", "exclude_indicator_id", "end_comparator",
--     "end_threshold", "end_count", "perf_within_tolerance" }
-- A document without them (an earlier build) saves its criteria as before.
create or replace function public.save_pathway(p_id uuid, p_pathway jsonb)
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
      comparator, threshold, reference, reference_mode, window_days, count_min, count_max,
      min_entries, program_day_id, session_measure, watch_action, movement_id, perf_metric,
      perf_sets, perf_reps, perf_weight, perf_duration_seconds, reference_days, reference_stat,
      exclude_indicator_id, end_comparator, end_threshold, end_count, perf_within_tolerance
    ) values (
      (r_criterion.e ->> 'id')::uuid, p_id, r_criterion.stage_id, (r_criterion.e ->> 'group_id')::uuid,
      (r_criterion.e ->> 'role')::public.criterion_role, (r_criterion.e ->> 'kind')::public.criterion_kind, r_criterion.ord,
      r_criterion.e ->> 'label', (r_criterion.e ->> 'indicator_id')::uuid,
      (r_criterion.e ->> 'aggregate')::public.criterion_aggregate,
      (r_criterion.e ->> 'comparator')::public.criterion_comparator, (r_criterion.e ->> 'threshold')::numeric,
      coalesce((r_criterion.e ->> 'reference')::public.criterion_reference, 'value'),
      coalesce((r_criterion.e ->> 'reference_mode')::public.criterion_reference_mode, 'absolute'),
      (r_criterion.e ->> 'window_days')::smallint, (r_criterion.e ->> 'count_min')::smallint,
      (r_criterion.e ->> 'count_max')::smallint, (r_criterion.e ->> 'min_entries')::smallint,
      (r_criterion.e ->> 'program_day_id')::uuid, (r_criterion.e ->> 'session_measure')::public.session_measure,
      (r_criterion.e ->> 'watch_action')::public.watch_action,
      (r_criterion.e ->> 'movement_id')::uuid, (r_criterion.e ->> 'perf_metric')::public.performance_metric,
      (r_criterion.e ->> 'perf_sets')::smallint, (r_criterion.e ->> 'perf_reps')::smallint,
      (r_criterion.e ->> 'perf_weight')::numeric, (r_criterion.e ->> 'perf_duration_seconds')::integer,
      (r_criterion.e ->> 'reference_days')::smallint,
      (r_criterion.e ->> 'reference_stat')::public.reference_statistic,
      (r_criterion.e ->> 'exclude_indicator_id')::uuid,
      (r_criterion.e ->> 'end_comparator')::public.criterion_comparator,
      (r_criterion.e ->> 'end_threshold')::numeric, (r_criterion.e ->> 'end_count')::smallint,
      coalesce((r_criterion.e ->> 'perf_within_tolerance')::boolean, false)
    )
    on conflict (id) do update set
      stage_id = excluded.stage_id, group_id = excluded.group_id, role = excluded.role,
      kind = excluded.kind, position = excluded.position, label = excluded.label,
      indicator_id = excluded.indicator_id, aggregate = excluded.aggregate,
      comparator = excluded.comparator, threshold = excluded.threshold,
      reference = excluded.reference, reference_mode = excluded.reference_mode,
      window_days = excluded.window_days,
      count_min = excluded.count_min, count_max = excluded.count_max,
      min_entries = excluded.min_entries, program_day_id = excluded.program_day_id,
      session_measure = excluded.session_measure, watch_action = excluded.watch_action,
      movement_id = excluded.movement_id, perf_metric = excluded.perf_metric,
      perf_sets = excluded.perf_sets, perf_reps = excluded.perf_reps,
      perf_weight = excluded.perf_weight, perf_duration_seconds = excluded.perf_duration_seconds,
      reference_days = excluded.reference_days, reference_stat = excluded.reference_stat,
      exclude_indicator_id = excluded.exclude_indicator_id,
      end_comparator = excluded.end_comparator, end_threshold = excluded.end_threshold,
      end_count = excluded.end_count, perf_within_tolerance = excluded.perf_within_tolerance,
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

revoke execute on function public.save_pathway(uuid, jsonb) from public, anon;
grant execute on function public.save_pathway(uuid, jsonb) to authenticated;
