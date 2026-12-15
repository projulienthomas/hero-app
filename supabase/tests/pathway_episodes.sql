-- Episodes and the steadier rolling reference (supabase/migrations/20261215150000_watch_episodes.sql),
-- as the seed account: save_pathway stores an episode with the watch rules it reads, drops a rule the
-- document no longer has from its list, and refuses an episode that reads anything but watch rules of
-- the pathway read from an indicator, or an indicator that is not yes / no. A cap or an offset only goes
-- with a rolling reference. Run with psql -v ON_ERROR_STOP=1 -f; everything is rolled back.
\set ON_ERROR_STOP 1

begin;

select id as uid from auth.users where email = 'test@hero.local' \gset
select set_config('request.jwt.claims',
                  json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
set local role authenticated;

insert into public.indicators (name, kind, min_value, max_value)
values ('Indicateur épisode A', 'scale', 0, 10) returning id as ind_a \gset
insert into public.indicators (name, kind) values ('Indicateur épisode B', 'yes_no')
returning id as ind_b \gset
select set_config('test.ind_a', :'ind_a', true);
select set_config('test.ind_b', :'ind_b', true);

select gen_random_uuid() as pathway_id \gset
select gen_random_uuid() as stage_id \gset
select gen_random_uuid() as rule_id \gset
select gen_random_uuid() as other_rule_id \gset
select gen_random_uuid() as episode_id \gset
select gen_random_uuid() as starts_id \gset
select set_config('test.pathway_id', :'pathway_id', true);
select set_config('test.stage_id', :'stage_id', true);
select set_config('test.rule_id', :'rule_id', true);
select set_config('test.other_rule_id', :'other_rule_id', true);
select set_config('test.episode_id', :'episode_id', true);
select set_config('test.starts_id', :'starts_id', true);

-- A watch rule against a capped rolling reference read further back, two episodes reading it
select public.save_pathway(:'pathway_id', jsonb_build_object(
  'name', 'Parcours épisodes', 'baseline_from', '2026-01-01', 'baseline_to', '2026-01-14',
  'stages', jsonb_build_array(jsonb_build_object(
    'id', :'stage_id', 'name', 'Étape 1',
    'criteria', jsonb_build_array(jsonb_build_object(
      'id', :'episode_id', 'role', 'advance', 'kind', 'episode', 'indicator_id', :'ind_b',
      'episode_rule_ids', jsonb_build_array(:'rule_id', :'other_rule_id'),
      'aggregate', 'matching_days', 'count_max', 0, 'window_days', 14, 'min_entries', 10)))),
  'watch', jsonb_build_array(
    jsonb_build_object(
      'id', :'rule_id', 'role', 'watch', 'kind', 'indicator', 'watch_action', 'alert',
      'label', 'Hausse A', 'indicator_id', :'ind_a', 'aggregate', 'consecutive_days',
      'comparator', 'gte', 'threshold', 2, 'reference', 'baseline', 'reference_days', 14,
      'reference_cap_plus', 1, 'reference_offset_days', 7, 'window_days', 28, 'min_entries', 2,
      'count_min', 2),
    jsonb_build_object(
      'id', :'other_rule_id', 'role', 'watch', 'kind', 'indicator', 'watch_action', 'alert',
      'label', 'Hausse B', 'indicator_id', :'ind_a', 'aggregate', 'average',
      'comparator', 'gte', 'threshold', 6, 'window_days', 7, 'min_entries', 3),
    jsonb_build_object(
      'id', :'starts_id', 'role', 'watch', 'kind', 'episode', 'watch_action', 'retreat',
      'episode_rule_ids', jsonb_build_array(:'rule_id'),
      'aggregate', 'starts', 'count_min', 3, 'window_days', 28, 'min_entries', 7))));

do $$
begin
  if (select row(episode_rule_ids, aggregate::text, count_max)::text from public.pathway_criteria
      where id = current_setting('test.episode_id')::uuid)
     is distinct from row(array[current_setting('test.rule_id')::uuid,
                                current_setting('test.other_rule_id')::uuid], 'matching_days', 0)::text then
    raise exception 'save_pathway did not keep the rules of an episode';
  end if;
  if (select row(reference_cap_plus, reference_offset_days)::text from public.pathway_criteria
      where id = current_setting('test.rule_id')::uuid) is distinct from '(1,7)' then
    raise exception 'save_pathway did not keep the cap and the offset of a rolling reference';
  end if;
end $$;

-- The second rule deleted: it leaves the episode's list, the first one stays
select public.save_pathway(:'pathway_id', jsonb_build_object(
  'name', 'Parcours épisodes', 'baseline_from', '2026-01-01', 'baseline_to', '2026-01-14',
  'stages', jsonb_build_array(jsonb_build_object(
    'id', :'stage_id', 'name', 'Étape 1',
    'criteria', jsonb_build_array(jsonb_build_object(
      'id', :'episode_id', 'role', 'advance', 'kind', 'episode', 'indicator_id', :'ind_b',
      'episode_rule_ids', jsonb_build_array(:'rule_id', :'other_rule_id'),
      'aggregate', 'matching_days', 'count_max', 0, 'window_days', 14, 'min_entries', 10)))),
  'watch', jsonb_build_array(jsonb_build_object(
    'id', :'rule_id', 'role', 'watch', 'kind', 'indicator', 'watch_action', 'alert',
    'label', 'Hausse A', 'indicator_id', :'ind_a', 'aggregate', 'consecutive_days',
    'comparator', 'gte', 'threshold', 2, 'reference', 'baseline', 'reference_days', 14,
    'window_days', 28, 'min_entries', 2, 'count_min', 2))));

do $$
begin
  if (select episode_rule_ids from public.pathway_criteria
      where id = current_setting('test.episode_id')::uuid)
     is distinct from array[current_setting('test.rule_id')::uuid] then
    raise exception 'a deleted rule stayed in the list of an episode';
  end if;
  if exists (select 1 from public.pathway_criteria where id = current_setting('test.starts_id')::uuid) then
    raise exception 'a watch rule left out of the document was kept';
  end if;
end $$;

do $$
declare
  v_pathway uuid := current_setting('test.pathway_id')::uuid;
  v_stage uuid := current_setting('test.stage_id')::uuid;
  v_rule uuid := current_setting('test.rule_id')::uuid;
  v_watch jsonb := jsonb_build_array(jsonb_build_object(
    'id', v_rule, 'role', 'watch', 'kind', 'indicator', 'watch_action', 'alert',
    'indicator_id', current_setting('test.ind_a'), 'aggregate', 'average', 'comparator', 'gte',
    'threshold', 2, 'window_days', 7, 'min_entries', 3));
  v_episode jsonb := jsonb_build_object(
    'id', gen_random_uuid(), 'role', 'advance', 'kind', 'episode',
    'aggregate', 'matching_days', 'count_max', 0, 'window_days', 14, 'min_entries', 10);
  v_advance uuid := gen_random_uuid();
begin
  -- An episode that reads an advance criterion
  begin
    perform public.save_pathway(v_pathway, jsonb_build_object(
      'name', 'Parcours épisodes', 'stages', jsonb_build_array(jsonb_build_object(
        'id', v_stage, 'name', 'Étape 1', 'criteria', jsonb_build_array(
          jsonb_build_object('id', v_advance, 'role', 'advance', 'kind', 'min_days', 'count_min', 3),
          v_episode || jsonb_build_object('episode_rule_ids', jsonb_build_array(v_advance))))),
      'watch', v_watch));
    raise exception 'an episode read an advance criterion';
  exception when sqlstate '22023' then
    null;
  end;
  -- An episode that reads a scale
  begin
    perform public.save_pathway(v_pathway, jsonb_build_object(
      'name', 'Parcours épisodes', 'stages', jsonb_build_array(jsonb_build_object(
        'id', v_stage, 'name', 'Étape 1', 'criteria', jsonb_build_array(
          v_episode || jsonb_build_object('indicator_id', current_setting('test.ind_a'))))),
      'watch', v_watch));
    raise exception 'an episode read an indicator that is not yes / no';
  exception when sqlstate '23514' then
    null;
  end;
  -- An episode that reads nothing
  begin
    perform public.save_pathway(v_pathway, jsonb_build_object(
      'name', 'Parcours épisodes', 'stages', jsonb_build_array(jsonb_build_object(
        'id', v_stage, 'name', 'Étape 1', 'criteria', jsonb_build_array(v_episode))),
      'watch', v_watch));
    raise exception 'an episode read nothing';
  exception when sqlstate '23514' then
    null;
  end;
  -- A cap without a rolling reference
  begin
    perform public.save_pathway(v_pathway, jsonb_build_object(
      'name', 'Parcours épisodes', 'baseline_from', '2026-01-01', 'baseline_to', '2026-01-14',
      'stages', jsonb_build_array(jsonb_build_object('id', v_stage, 'name', 'Étape 1')),
      'watch', jsonb_build_array(v_watch -> 0 || jsonb_build_object(
        'reference', 'baseline', 'reference_cap_plus', 1))));
    raise exception 'a cap was kept without a rolling reference';
  exception when sqlstate '23514' then
    null;
  end;
end $$;

rollback;
