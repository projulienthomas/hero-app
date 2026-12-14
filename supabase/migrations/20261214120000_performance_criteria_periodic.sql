-- Performance criteria, a baseline compared in percent, periodic indicators and two progression rules.
--
-- * pathway_criteria.kind 'performance' (ADR-0004): a stage criterion met once a session of the window
--   holds `perf_sets` working sets of `movement_id` that reach the target. `perf_metric` says which
--   measure the target is about: reps (`perf_reps`, at `perf_weight` or more when it is set), duration
--   (`perf_duration_seconds`, same) or weight (`perf_weight`, with `perf_reps` or more when it is set).
--   Evaluated in the app from the logged sets, like every criterion.
-- * pathway_criteria.reference_mode: a criterion compared to the baseline compares the difference of
--   the averages (absolute, as before) or that difference in percent of the baseline's average
--   (percent: "-30 %" is a threshold of -30).
-- * indicators.cadence 'periodic' with interval_days: an indicator noted every n days (a monthly check),
--   on the day it is noted. Only the journal shows when the next one comes; the reminders leave it out.
-- * slots.progression_rule 'duration' (the seconds of a timed set go up by progression_step once every
--   set reached its target) and 'volume_then_load' (reps go up to the top of the range, then the load
--   goes up by the movement's increment and the reps start again from the bottom). save_slot still only
--   takes the first three rules: the app writes the rule and the step on the slot row itself.
--
-- A value added to an enum cannot be used in the transaction that adds it: the checks below compare
-- the enums as text.

alter type public.criterion_kind add value if not exists 'performance';
alter type public.indicator_cadence add value if not exists 'periodic';
alter type public.progression_rule add value if not exists 'duration';
alter type public.progression_rule add value if not exists 'volume_then_load';

create type public.performance_metric as enum ('reps', 'duration', 'weight');
create type public.criterion_reference_mode as enum ('absolute', 'percent');

-- Criteria -----------------------------------------------------------------------------------------

alter table public.pathway_criteria
  add column movement_id uuid references public.movements (id) on delete cascade,
  add column perf_metric public.performance_metric,
  add column perf_sets smallint check (perf_sets between 1 and 20),
  add column perf_reps smallint check (perf_reps between 1 and 1000),
  add column perf_weight numeric check (perf_weight between 0 and 1000),
  add column perf_duration_seconds integer check (perf_duration_seconds between 1 and 86400),
  add column reference_mode public.criterion_reference_mode not null default 'absolute',
  add constraint pathway_criteria_reference_mode check (
    reference_mode = 'absolute' or reference = 'baseline'
  ),
  -- The shape of a performance criterion; every other kind has none of its columns
  add constraint pathway_criteria_performance check (
    case when kind::text = 'performance' then
      role = 'advance' and movement_id is not null and perf_metric is not null
      and perf_sets is not null and indicator_id is null and aggregate is null
      and comparator is null and threshold is null and reference = 'value'
      and count_min is null and count_max is null and min_entries is null
      and program_day_id is null and session_measure is null and confirmed_on is null
      and case perf_metric
            when 'reps' then perf_reps is not null and perf_duration_seconds is null
            when 'duration' then perf_duration_seconds is not null and perf_reps is null
            when 'weight' then perf_weight is not null and perf_duration_seconds is null
          end
    else
      movement_id is null and perf_metric is null and perf_sets is null and perf_reps is null
      and perf_weight is null and perf_duration_seconds is null
    end
  );

comment on column public.pathway_criteria.movement_id is
  'A performance criterion: the movement whose logged working sets are read.';
comment on column public.pathway_criteria.perf_sets is
  'A performance criterion: working sets of one session that must reach the target.';
comment on column public.pathway_criteria.reference_mode is
  'A criterion compared to the baseline: absolute difference of the averages, or percent of the baseline average.';

create index pathway_criteria_movement_idx on public.pathway_criteria (movement_id);

-- A performance criterion reads a library movement or one of its owner's
create function private.check_pathway_criterion_movement()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.movement_id is not null and not exists (
    select 1 from public.movements m
    where m.id = new.movement_id and (m.owner_id is null or m.owner_id = new.owner_id)
  ) then
    raise exception 'Unknown movement' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_pathway_criterion_movement() from public, anon, authenticated;

create trigger check_pathway_criterion_movement before insert or update of movement_id, owner_id
  on public.pathway_criteria
  for each row execute function private.check_pathway_criterion_movement();

-- Indicators ---------------------------------------------------------------------------------------

alter table public.indicators
  add column interval_days smallint check (interval_days between 2 and 365),
  add constraint indicators_periodic_shape check (
    (cadence::text = 'periodic') = (interval_days is not null)
  );

comment on column public.indicators.interval_days is
  'A periodic indicator: noted every interval_days days, on the day it is noted.';

-- Slots --------------------------------------------------------------------------------------------

alter table public.slots
  add column progression_step smallint check (progression_step between 1 and 600);

comment on column public.slots.progression_step is
  'The duration rule: seconds added to each set once every set reached its target. Ignored by the other rules.';

-- save_pathway -------------------------------------------------------------------------------------
-- As before, with the columns of a performance criterion and the reference mode in each criterion:
--   { ..., "movement_id", "perf_metric", "perf_sets", "perf_reps", "perf_weight",
--     "perf_duration_seconds", "reference_mode" }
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
      perf_sets, perf_reps, perf_weight, perf_duration_seconds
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
      (r_criterion.e ->> 'perf_weight')::numeric, (r_criterion.e ->> 'perf_duration_seconds')::integer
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
