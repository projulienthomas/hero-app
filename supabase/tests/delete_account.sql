-- public.delete_account() (supabase/migrations/20261209100000_delete_account.sql)
--
-- Two throwaway users, A and B, each with a row in every table a user can own. A deletes their account:
-- nothing of A is left, B and the shared library are intact, an anonymous call is refused, a second
-- call does nothing. Everything runs in one transaction that is rolled back.
--
--   psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/delete_account.sql

\set ON_ERROR_STOP 1
\set user_a '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set user_b '''bbbbbbbb-0000-4000-8000-00000000000b'''

begin;

-- Sign-up: the on_auth_user_created trigger sets up each profile, its movements and an empty program
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, '', now(),
       '{"provider": "email", "providers": ["email"]}', '{}', now(), now()
from (values (:user_a::uuid, 'delete-a@hero.test'), (:user_b::uuid, 'delete-b@hero.test')) u(id, email);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text), 'email', now(), now()
from (values (:user_a::uuid), (:user_b::uuid)) u(id);

-- A movement of the shared library (owner null)
insert into public.movements (id, name) values ('cccccccc-0000-4000-8000-00000000000c', 'Exercice partagé');

-- A row in every table, for both users
create function pg_temp.fill(p_uid uuid) returns void language plpgsql as $$
declare
  v_movement uuid;
  v_alternative uuid;
  v_program uuid;
  v_day uuid;
  v_slot uuid;
  v_session uuid;
  v_logged uuid;
  v_indicator uuid;
  v_pathway uuid;
  v_stage uuid;
  v_group uuid;
  v_type uuid;
  v_legacy_session uuid;
  v_exercise_user uuid;
  v_legacy_program uuid;
  v_program_exercise uuid;
begin
  insert into public.movements (owner_id, name) values (p_uid, 'Exercice 1') returning id into v_movement;
  -- A movement with a definition key, so its logged sets earn trophies
  select id into v_alternative from public.movements
  where owner_id = p_uid and definition_key in (select exercise_key from public.trophy_definitions)
  order by created_at limit 1;
  insert into public.movement_settings (user_id, movement_id, unilateral)
  values (p_uid, 'cccccccc-0000-4000-8000-00000000000c', true);

  insert into public.programs (owner_id, name) values (p_uid, 'Programme A') returning id into v_program;
  update public.profiles set active_program_id = v_program where id = p_uid;
  insert into public.program_days (program_id, name, position) values (v_program, 'Jour 1', 0)
  returning id into v_day;
  insert into public.slots (program_day_id, position, movement_id) values (v_day, 0, v_movement)
  returning id into v_slot;
  insert into public.set_prescriptions (slot_id, position) values (v_slot, 0);
  insert into public.slot_alternatives (slot_id, movement_id, position)
  values (v_slot, 'cccccccc-0000-4000-8000-00000000000c', 0), (v_slot, v_alternative, 1);

  insert into public.sessions (owner_id, date_session, body_weight, program_day_id)
  values (p_uid, now(), 80, v_day) returning id into v_session;
  insert into public.logged_exercises (owner_id, movement_id, session_id, slot_id)
  values (p_uid, v_alternative, v_session, v_slot) returning id into v_logged;
  insert into public.logged_sets (logged_exercise_id, set_order, weight, reps)
  values (v_logged, 0, 300, 10), (v_logged, 1, 300, 10);

  insert into public.indicators (owner_id, name, kind, min_value, max_value)
  values (p_uid, 'Indicateur A', 'scale', 0, 10) returning id into v_indicator;
  insert into public.indicator_entries (owner_id, indicator_id, entry_date, value_number)
  values (p_uid, v_indicator, current_date - 1, 5);

  insert into public.pathways (owner_id, name) values (p_uid, 'Parcours A') returning id into v_pathway;
  insert into public.pathway_stages (owner_id, pathway_id, position, name)
  values (p_uid, v_pathway, 0, 'Étape 1') returning id into v_stage;
  insert into public.pathway_stage_days (owner_id, stage_id, program_day_id) values (p_uid, v_stage, v_day);
  insert into public.pathway_criterion_groups (owner_id, stage_id, min_met) values (p_uid, v_stage, 1)
  returning id into v_group;
  insert into public.pathway_criteria (owner_id, pathway_id, stage_id, group_id, role, kind, label)
  values (p_uid, v_pathway, v_stage, v_group, 'advance', 'manual', 'Critère 1');
  insert into public.pathway_criteria (owner_id, pathway_id, stage_id, role, kind, indicator_id, aggregate,
                                       comparator, threshold, window_days, min_entries, watch_action)
  values (p_uid, v_pathway, null, 'watch', 'indicator', v_indicator, 'average', 'gte', 5, 7, 3, 'alert');
  insert into public.pathway_transitions (owner_id, pathway_id, kind, to_stage_id, effective_on)
  values (p_uid, v_pathway, 'start', v_stage, current_date - 1);

  insert into public.feedbacks (owner_id, subject, message) values (p_uid, 'Sujet', 'Message');

  -- Mongo-era rows
  insert into legacy.exercise_types (owner_id, name, timer_seconds, rep_range_1, rep_range_2, rep_range_3)
  values (p_uid, 'Exercice 1', 90, '8-10', '8-10', '8-10') returning id into v_type;
  insert into legacy.movement_map (legacy_id, movement_id) values (v_type, v_movement);
  insert into legacy.sessions (owner_id, date_session, type_session, body_weight)
  values (p_uid, now(), 'Other', 80) returning id into v_legacy_session;
  insert into legacy.exercise_users (owner_id, type_id, session_id) values (p_uid, v_type, v_legacy_session)
  returning id into v_exercise_user;
  insert into legacy.exercise_sets (exercise_user_id, set_order, weight, reps) values (v_exercise_user, 0, 50, 8);
  insert into legacy.programs (owner_id, session_type) values (p_uid, 'Other') returning id into v_legacy_program;
  insert into legacy.program_exercises (program_id, exercise_type_id, "order")
  values (v_legacy_program, v_type, 0) returning id into v_program_exercise;
  insert into legacy.program_exercise_alternatives (program_exercise_id, exercise_type_id, position)
  values (v_program_exercise, v_type, 0);
end;
$$;

select pg_temp.fill(:user_a::uuid);
select pg_temp.fill(:user_b::uuid);

-- Every row a user owns, table by table (rows reached through a parent are counted through it)
create function pg_temp.owned(p_uid uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'auth.users', (select count(*) from auth.users where id = p_uid),
    'auth.identities', (select count(*) from auth.identities where user_id = p_uid),
    'profiles', (select count(*) from public.profiles where id = p_uid),
    'movements', (select count(*) from public.movements where owner_id = p_uid),
    'movement_settings', (select count(*) from public.movement_settings where user_id = p_uid),
    'programs', (select count(*) from public.programs where owner_id = p_uid),
    'program_days', (select count(*) from public.program_days d join public.programs p on p.id = d.program_id
                     where p.owner_id = p_uid),
    'slots', (select count(*) from public.slots s join public.program_days d on d.id = s.program_day_id
              join public.programs p on p.id = d.program_id where p.owner_id = p_uid),
    'set_prescriptions', (select count(*) from public.set_prescriptions sp join public.slots s on s.id = sp.slot_id
                          join public.program_days d on d.id = s.program_day_id
                          join public.programs p on p.id = d.program_id where p.owner_id = p_uid),
    'slot_alternatives', (select count(*) from public.slot_alternatives sa join public.slots s on s.id = sa.slot_id
                          join public.program_days d on d.id = s.program_day_id
                          join public.programs p on p.id = d.program_id where p.owner_id = p_uid),
    'sessions', (select count(*) from public.sessions where owner_id = p_uid),
    'logged_exercises', (select count(*) from public.logged_exercises where owner_id = p_uid),
    'logged_sets', (select count(*) from public.logged_sets ls
                    join public.logged_exercises le on le.id = ls.logged_exercise_id where le.owner_id = p_uid),
    'trophies', (select count(*) from public.trophies where owner_id = p_uid),
    'trophies_awarded', (select count(*) from public.trophies where owner_id = p_uid and logged_exercise_id is not null),
    'indicators', (select count(*) from public.indicators where owner_id = p_uid),
    'indicator_entries', (select count(*) from public.indicator_entries where owner_id = p_uid),
    'pathways', (select count(*) from public.pathways where owner_id = p_uid),
    'pathway_stages', (select count(*) from public.pathway_stages where owner_id = p_uid),
    'pathway_stage_days', (select count(*) from public.pathway_stage_days where owner_id = p_uid),
    'pathway_criterion_groups', (select count(*) from public.pathway_criterion_groups where owner_id = p_uid),
    'pathway_criteria', (select count(*) from public.pathway_criteria where owner_id = p_uid),
    'pathway_transitions', (select count(*) from public.pathway_transitions where owner_id = p_uid),
    'feedbacks', (select count(*) from public.feedbacks where owner_id = p_uid),
    'legacy.exercise_types', (select count(*) from legacy.exercise_types where owner_id = p_uid),
    'legacy.movement_map', (select count(*) from legacy.movement_map mm
                            where mm.legacy_id in (select id from legacy.exercise_types where owner_id = p_uid)),
    'legacy.sessions', (select count(*) from legacy.sessions where owner_id = p_uid),
    'legacy.exercise_users', (select count(*) from legacy.exercise_users where owner_id = p_uid),
    'legacy.exercise_sets', (select count(*) from legacy.exercise_sets es
                             join legacy.exercise_users eu on eu.id = es.exercise_user_id where eu.owner_id = p_uid),
    'legacy.programs', (select count(*) from legacy.programs where owner_id = p_uid),
    'legacy.program_exercises', (select count(*) from legacy.program_exercises pe
                                 join legacy.programs p on p.id = pe.program_id where p.owner_id = p_uid),
    'legacy.program_exercise_alternatives', (select count(*) from legacy.program_exercise_alternatives a
                                             join legacy.program_exercises pe on pe.id = a.program_exercise_id
                                             join legacy.programs p on p.id = pe.program_id where p.owner_id = p_uid));
$$;

create temp table before_delete as
select pg_temp.owned(:user_b::uuid) as user_b,
       (select count(*) from public.movements where owner_id is null) as library,
       (select count(*) from legacy.movement_map) as movement_map;

-- Every table has rows for A before the deletion
do $$
declare v_entry record;
begin
  for v_entry in select key, value from jsonb_each(pg_temp.owned('aaaaaaaa-0000-4000-8000-00000000000a')) loop
    if v_entry.value::int = 0 then
      raise exception 'The test did not fill %', v_entry.key;
    end if;
  end loop;
end $$;

-- An anonymous call is refused: the anon role cannot run it
set local role anon;
do $$
begin
  perform public.delete_account();
  raise exception 'An anonymous call went through';
exception when insufficient_privilege then
  null;
end $$;
reset role;

-- The authenticated role without a user (no subject in the token) is refused too
set local role authenticated;
select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
do $$
begin
  perform public.delete_account();
  raise exception 'A call without a user went through';
exception when insufficient_privilege then
  null;
end $$;

-- A deletes their account; a second call (a retry) does nothing
select set_config('request.jwt.claims',
                  json_build_object('sub', :user_a, 'role', 'authenticated')::text, true);
select public.delete_account();
select public.delete_account();
reset role;

do $$
declare
  v_entry record;
  v_before before_delete;
  v_after jsonb := pg_temp.owned('bbbbbbbb-0000-4000-8000-00000000000b');
begin
  for v_entry in select key, value from jsonb_each(pg_temp.owned('aaaaaaaa-0000-4000-8000-00000000000a')) loop
    if v_entry.value::int <> 0 then
      raise exception '% rows of the deleted account are left in %', v_entry.value, v_entry.key;
    end if;
  end loop;

  select * into v_before from before_delete;
  if v_after <> v_before.user_b then
    raise exception 'The other user''s rows changed: % became %', v_before.user_b, v_after;
  end if;
  if (select count(*) from public.movements where owner_id is null) <> v_before.library then
    raise exception 'The shared library changed';
  end if;
  if (select count(*) from legacy.movement_map) <> v_before.movement_map - 1 then
    raise exception 'Only the deleted account''s movement map row goes';
  end if;
  if not exists (select 1 from public.movements where id = 'cccccccc-0000-4000-8000-00000000000c') then
    raise exception 'The library movement used by the deleted account is gone';
  end if;
  raise notice 'delete_account: ok';
end $$;

rollback;
