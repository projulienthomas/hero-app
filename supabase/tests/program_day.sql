-- save_program_day, called as the seed account: removing a slot leaves no superset of one, and a
-- timed movement added to a day gets 3 sets of 30-45 seconds (a movement counted in reps, 8-12).
-- Run with psql -v ON_ERROR_STOP=1 -f; everything is rolled back.
begin;

select id as uid from auth.users where email = 'test@hero.local' \gset
select set_config('request.jwt.claims',
                  json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
set local role authenticated;

insert into public.programs (owner_id, name) values (:'uid', 'Programme A') returning id as program_id \gset
insert into public.program_days (program_id, name, position) values (:'program_id', 'Jour 1', 1)
returning id as day_id \gset
select set_config('test.day_id', :'day_id', true);
insert into public.movements (owner_id, name) values (:'uid', 'Exercice 1') returning id as m1 \gset
insert into public.movements (owner_id, name) values (:'uid', 'Exercice 2') returning id as m2 \gset
insert into public.movements (owner_id, name, measure) values (:'uid', 'Exercice 3', 'duration')
returning id as m3 \gset

select public.save_program_day(:'day_id', jsonb_build_array(
  jsonb_build_object('movement_id', :'m1'),
  jsonb_build_object('movement_id', :'m2')));
select id as s1 from public.slots where program_day_id = :'day_id' and position = 1 \gset
select id as s2 from public.slots where program_day_id = :'day_id' and position = 2 \gset

-- Pair the two slots
select public.save_slot(:'s1', jsonb_build_object('superset_with', :'s2'),
                        '[{"rep_min": 8, "rep_max": 12}]'::jsonb);

do $$
begin
  if (select count(distinct superset_group) from public.slots
      where program_day_id = current_setting('test.day_id')::uuid and superset_group is not null) <> 1
     or (select count(*) from public.slots
         where program_day_id = current_setting('test.day_id')::uuid and superset_group is not null) <> 2 then
    raise exception 'the two slots are not paired';
  end if;
end $$;

-- Remove the second slot and add the timed movement
select public.save_program_day(:'day_id', jsonb_build_array(
  jsonb_build_object('id', :'s1', 'movement_id', :'m1'),
  jsonb_build_object('movement_id', :'m3')));

do $$
declare
  v_day uuid := current_setting('test.day_id')::uuid;
begin
  if exists (select 1 from public.slots where program_day_id = v_day and superset_group is not null) then
    raise exception 'a slot is left alone in its superset group';
  end if;
  if (select array_agg(p.rep_min || '-' || p.rep_max order by p.position)
      from public.set_prescriptions p join public.slots s on s.id = p.slot_id
      join public.movements m on m.id = s.movement_id
      where s.program_day_id = v_day and m.measure = 'duration') is distinct from '{30-45,30-45,30-45}' then
    raise exception 'a timed movement added to a day does not get 3 sets of 30-45 seconds';
  end if;
end $$;

-- A movement counted in reps keeps 3 × 8-12
select public.save_program_day(:'day_id', jsonb_build_array(
  jsonb_build_object('movement_id', :'m2')));
do $$
begin
  if (select array_agg(p.rep_min || '-' || p.rep_max order by p.position)
      from public.set_prescriptions p join public.slots s on s.id = p.slot_id
      where s.program_day_id = current_setting('test.day_id')::uuid) is distinct from '{8-12,8-12,8-12}' then
    raise exception 'a movement counted in reps does not get 3 sets of 8-12';
  end if;
end $$;

-- No stored superset of one anywhere, and the trophy texts are French
reset role;
do $$
begin
  if exists (select 1 from public.slots s
             where s.superset_group is not null
               and not exists (select 1 from public.slots o
                               where o.program_day_id = s.program_day_id
                                 and o.superset_group = s.superset_group and o.id <> s.id)) then
    raise exception 'a slot is alone in its superset group';
  end if;
  if exists (select 1 from public.trophy_definitions where reward_text ~ '[A-Za-z]!$')
     or exists (select 1 from public.trophies where reward_text ~ '[A-Za-z]!$') then
    raise exception 'a trophy text is still in English';
  end if;
end $$;

rollback;
