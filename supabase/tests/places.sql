-- Places and variants (supabase/migrations/20261215100000_equipment_places.sql), as the seed account
-- and a throwaway user B: each sees and writes only their own places, a session only goes to a place
-- of its own user, and save_program_day keeps the dose and label of the alternatives still listed.
-- Run with psql -v ON_ERROR_STOP=1 -f; everything is rolled back.
\set ON_ERROR_STOP 1
\set user_b '''bbbbbbbb-0000-4000-8000-0000000000e1'''

begin;

-- User B signs up: the on_auth_user_created trigger sets up the profile
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :user_b::uuid, 'authenticated', 'authenticated',
        'places-b@hero.test', '', now(), '{"provider": "email", "providers": ["email"]}', '{}', now(), now());

select id as uid from auth.users where email = 'test@hero.local' \gset
select set_config('test.user_b', :user_b, true);
select set_config('test.uid', :'uid', true);

-- The seed account: a place, a day with a slot and an alternative with its own dose
select set_config('request.jwt.claims',
                  json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
set local role authenticated;

insert into public.places (name, equipment, band_levels, dumbbell_min_kg, dumbbell_step_kg)
values ('Lieu A', '{dumbbell,bands}', 5, 2, 2) returning id as place_a \gset
select set_config('test.place_a', :'place_a', true);

insert into public.programs (owner_id, name) values (:'uid', 'Programme A') returning id as program_id \gset
insert into public.program_days (program_id, name, position) values (:'program_id', 'Jour 1', 1)
returning id as day_id \gset
select set_config('test.day_id', :'day_id', true);
insert into public.movements (owner_id, name) values (:'uid', 'Exercice 1') returning id as m1 \gset
insert into public.movements (owner_id, name) values (:'uid', 'Exercice 2') returning id as m2 \gset
insert into public.movements (owner_id, name) values (:'uid', 'Exercice 3') returning id as m3 \gset
select set_config('test.m2', :'m2', true);
select set_config('test.m3', :'m3', true);

select public.save_program_day(:'day_id', jsonb_build_array(
  jsonb_build_object('movement_id', :'m1', 'alternative_ids', jsonb_build_array(:'m2', :'m3'))));
select id as s1 from public.slots where program_day_id = :'day_id' \gset
select set_config('test.s1', :'s1', true);

update public.slot_alternatives
set label = 'Version A', set_count = 2, rep_min = 15, rep_max = 20, hold_seconds = 5, load_kg = 3
where slot_id = :'s1' and movement_id = :'m2';

-- The day saved again, the alternatives swapped and m3 dropped then put back: m2 keeps its dose
select public.save_program_day(:'day_id', jsonb_build_array(
  jsonb_build_object('id', :'s1', 'movement_id', :'m1', 'alternative_ids', jsonb_build_array(:'m3', :'m2', :'m2'))));

do $$
declare
  v_slot uuid := current_setting('test.s1')::uuid;
begin
  if (select row(label, set_count, rep_min, rep_max, hold_seconds, load_kg, position)::text
      from public.slot_alternatives
      where slot_id = v_slot and movement_id = current_setting('test.m2')::uuid)
     is distinct from '("Version A",2,15,20,5,3,2)' then
    raise exception 'save_program_day lost the dose of an alternative still listed';
  end if;
  if (select position from public.slot_alternatives
      where slot_id = v_slot and movement_id = current_setting('test.m3')::uuid) <> 1 then
    raise exception 'an alternative did not take its new position';
  end if;
  begin
    update public.slot_alternatives set rep_min = 20, rep_max = 10
    where slot_id = v_slot and movement_id = current_setting('test.m2')::uuid;
    raise exception 'a variant''s range upside down was accepted';
  exception when check_violation then
    null;
  end;
end $$;

-- Dropped from the list, the alternative goes
select public.save_program_day(:'day_id', jsonb_build_array(
  jsonb_build_object('id', :'s1', 'movement_id', :'m1', 'alternative_ids', jsonb_build_array(:'m3'))));
do $$
begin
  if exists (select 1 from public.slot_alternatives
             where slot_id = current_setting('test.s1')::uuid
               and movement_id = current_setting('test.m2')::uuid) then
    raise exception 'an alternative no longer listed was kept';
  end if;
end $$;

-- A session at the account's own place
insert into public.sessions (owner_id, date_session, body_weight, place_id)
values (:'uid', now(), 0, :'place_a') returning id as session_a \gset
select set_config('test.session_a', :'session_a', true);

do $$
begin
  begin
    insert into public.places (name) values ('lieu a');
    raise exception 'a second place of the same name was accepted';
  exception when unique_violation then
    null;
  end;
end $$;

-- User B: sees none of it, changes none of it, cannot put a session at the seed account's place
reset role;
select set_config('request.jwt.claims',
                  json_build_object('sub', current_setting('test.user_b'), 'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_b uuid := current_setting('test.user_b')::uuid;
  v_place uuid := current_setting('test.place_a')::uuid;
  v_count integer;
begin
  if exists (select 1 from public.places where id = v_place) then
    raise exception 'user B sees the place of another user';
  end if;
  update public.places set name = 'Pris' where id = v_place;
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'user B renamed the place of another user';
  end if;
  delete from public.places where id = v_place;
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'user B deleted the place of another user';
  end if;
  begin
    insert into public.places (owner_id, name) values (current_setting('test.uid')::uuid, 'Autre');
    raise exception 'user B created a place for someone else';
  exception when insufficient_privilege then
    null;
  end;
  begin
    insert into public.sessions (owner_id, date_session, body_weight, place_id)
    values (v_b, now(), 0, v_place);
    raise exception 'user B put a session at the place of another user';
  exception when check_violation then
    null;
  end;
  -- Their own place: fine, and their session can go there
  insert into public.places (name) values ('Lieu A');
  insert into public.sessions (owner_id, date_session, body_weight, place_id)
  select v_b, now(), 0, id from public.places where owner_id = v_b;
end $$;

-- The place deleted by its owner: the session stays, without a place
reset role;
select set_config('request.jwt.claims',
                  json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
set local role authenticated;
delete from public.places where id = :'place_a';
do $$
begin
  if (select place_id from public.sessions where id = current_setting('test.session_a')::uuid) is not null then
    raise exception 'a session kept the place that was deleted';
  end if;
end $$;

rollback;
