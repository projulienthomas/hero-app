-- Episodes and a steadier rolling reference (ADR-0015).
--
-- * criterion_kind 'episode': a criterion or watch rule that reads « episode days »: a day on which one
--   of the pathway's watch rules listed in episode_rule_ids was triggered, or the yes / no indicator
--   indicator_id was « oui ». aggregate says what is counted over the window:
--     matching_days     the episode days, against count_min and / or count_max (as for an indicator);
--     consecutive_days  the current episode, count_min episode days in a row or more;
--     starts            the episodes that began in the window (an episode day after a day that was
--                       not one), count_min or more.
--   min_entries: the days with something read (an entry of the yes / no indicator or of a listed
--   rule's indicator) needed before anything is concluded. Evaluated in the app, never in SQL.
-- * pathway_criteria.reference_cap_plus: a rolling reference is capped at the pathway's fixed period
--   plus this offset (the lower of the two is used); without values over that period, the rolling
--   reference alone.
-- * pathway_criteria.reference_offset_days: a rolling reference read that many days further back,
--   leaving a gap between it and the window.
-- Every new column is nullable: a criterion saved before reads as it did.
--
-- A value added to an enum cannot be used in the transaction that adds it: the checks below compare
-- the enums as text.

alter type public.criterion_kind add value if not exists 'episode';
alter type public.criterion_aggregate add value if not exists 'starts';

alter table public.pathway_criteria
  add column episode_rule_ids uuid[],
  add column reference_cap_plus numeric,
  add column reference_offset_days smallint check (reference_offset_days between 1 and 180);

comment on column public.pathway_criteria.episode_rule_ids is
  'An episode criterion: the watch rules of the pathway whose triggered days are episode days.';
comment on column public.pathway_criteria.reference_cap_plus is
  'A rolling reference capped at the mean of the pathway''s fixed period plus this offset.';
comment on column public.pathway_criteria.reference_offset_days is
  'A rolling reference read this many days before the window instead of just before it.';

alter table public.pathway_criteria drop constraint pathway_criteria_shape;
alter table public.pathway_criteria add constraint pathway_criteria_shape check (
  case kind::text
    when 'indicator' then
      indicator_id is not null and aggregate is not null and comparator is not null
      and threshold is not null and window_days is not null
      and min_entries is not null and min_entries <= window_days
      and program_day_id is null and session_measure is null and confirmed_on is null
      and aggregate::text <> 'starts'
      and (reference = 'value' or aggregate::text in ('average', 'consecutive_days'))
      and case aggregate::text
            when 'matching_days' then
              (count_min is not null or count_max is not null)
              and (count_min is null or count_max is null or count_max >= count_min)
            when 'consecutive_days' then
              count_min is not null and count_min <= window_days and count_max is null
            else count_min is null and count_max is null
          end
    when 'episode' then
      (indicator_id is not null or coalesce(cardinality(episode_rule_ids), 0) > 0)
      and aggregate is not null
      and aggregate::text in ('matching_days', 'consecutive_days', 'starts')
      and comparator is null and threshold is null and reference = 'value'
      and window_days is not null and min_entries is not null and min_entries <= window_days
      and program_day_id is null and session_measure is null and confirmed_on is null
      and case aggregate::text
            when 'matching_days' then
              (count_min is not null or count_max is not null)
              and (count_min is null or count_max is null or count_max >= count_min)
            else count_min is not null and count_min <= window_days and count_max is null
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

-- The rules of an episode only on an episode; a cap and an offset only on a rolling reference
alter table public.pathway_criteria add constraint pathway_criteria_episode check (
  (episode_rule_ids is null or kind::text = 'episode')
  and (reference_cap_plus is null or reference_days is not null)
  and (reference_offset_days is null or reference_days is not null)
);

-- An episode reads a yes / no indicator
create function private.check_pathway_criterion_episode()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind::text = 'episode' and new.indicator_id is not null and not exists (
    select 1 from public.indicators i
    where i.id = new.indicator_id and i.owner_id = new.owner_id and i.kind = 'yes_no'
  ) then
    raise exception 'An episode reads a yes / no indicator of yours' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_pathway_criterion_episode() from public, anon, authenticated;

create trigger check_pathway_criterion_episode before insert or update of kind, indicator_id, owner_id
  on public.pathway_criteria
  for each row execute function private.check_pathway_criterion_episode();

-- save_pathway -------------------------------------------------------------------------------------
-- As before, with the columns of this migration in each criterion:
--   { ..., "episode_rule_ids": [criterion ids], "reference_cap_plus", "reference_offset_days" }
-- A document without them (an earlier build) saves its criteria as before. The rules an episode
-- reads are watch rules of the same pathway read from an indicator; one the document no longer has is
-- dropped from the list.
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
      exclude_indicator_id, end_comparator, end_threshold, end_count, perf_within_tolerance,
      episode_rule_ids, reference_cap_plus, reference_offset_days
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
      coalesce((r_criterion.e ->> 'perf_within_tolerance')::boolean, false),
      case when jsonb_typeof(r_criterion.e -> 'episode_rule_ids') = 'array' then
        array(select value::uuid from jsonb_array_elements_text(r_criterion.e -> 'episode_rule_ids'))
      end,
      (r_criterion.e ->> 'reference_cap_plus')::numeric,
      (r_criterion.e ->> 'reference_offset_days')::smallint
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
      episode_rule_ids = excluded.episode_rule_ids,
      reference_cap_plus = excluded.reference_cap_plus,
      reference_offset_days = excluded.reference_offset_days,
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

  -- An episode reads watch rules of this pathway, each read from an indicator; a rule deleted above
  -- leaves its list
  update public.pathway_criteria c
  set episode_rule_ids = array(
    select r from unnest(c.episode_rule_ids) r
    where exists (select 1 from public.pathway_criteria x where x.id = r and x.pathway_id = p_id)
  )
  where c.pathway_id = p_id and c.episode_rule_ids is not null
    and exists (
      select 1 from unnest(c.episode_rule_ids) r
      where not exists (select 1 from public.pathway_criteria x where x.id = r and x.pathway_id = p_id)
    );
  if exists (
    select 1 from public.pathway_criteria c, unnest(c.episode_rule_ids) r
    where c.pathway_id = p_id
      and not exists (
        select 1 from public.pathway_criteria x
        where x.id = r and x.pathway_id = p_id and x.role = 'watch' and x.kind = 'indicator'
      )
  ) then
    raise exception 'An episode reads watch rules of its pathway that read an indicator'
      using errcode = '22023';
  end if;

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
