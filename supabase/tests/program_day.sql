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

-- The data repair of 20261209110000_program_day_superset_and_timed_defaults.sql moves a timed slot
-- still on the untouched 3 × 8-12 default to 30-45 seconds, and leaves every other prescription
-- alone: one whose bounds are null, one with 4 sets, one with a rest of its own.
insert into public.program_days (program_id, name, position) values (:'program_id', 'Jour 2', 2)
returning id as day2_id \gset
insert into public.slots (program_day_id, position, movement_id) values (:'day2_id', 1, :'m3')
returning id as t_default \gset
insert into public.slots (program_day_id, position, movement_id) values (:'day2_id', 2, :'m3')
returning id as t_null \gset
insert into public.slots (program_day_id, position, movement_id) values (:'day2_id', 3, :'m3')
returning id as t_four \gset
insert into public.slots (program_day_id, position, movement_id) values (:'day2_id', 4, :'m3')
returning id as t_rest \gset
insert into public.set_prescriptions (slot_id, position, rep_min, rep_max, load_rule, rest_seconds)
select s.id, g,
       case when s.id = :'t_null'::uuid then null else 8 end,
       case when s.id = :'t_null'::uuid then null else 12 end,
       case when g = 1 then 'none'::public.load_rule else 'same' end,
       case when s.id = :'t_rest'::uuid and g = 2 then 90 end
from public.slots s
cross join generate_series(1, 4) g
where s.program_day_id = :'day2_id' and (g <= 3 or s.id = :'t_four'::uuid);
select set_config('test.t_default', :'t_default', true);
select set_config('test.t_null', :'t_null', true);
select set_config('test.t_four', :'t_four', true);
select set_config('test.t_rest', :'t_rest', true);

-- The migration's statement, as it is written there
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

do $$
declare
  v_ranges text[];
begin
  select array_agg(coalesce(rep_min || '-' || rep_max, 'none') order by position) into v_ranges
  from public.set_prescriptions where slot_id = current_setting('test.t_default')::uuid;
  if v_ranges is distinct from '{30-45,30-45,30-45}' then
    raise exception 'an untouched timed default is not repaired: %', v_ranges;
  end if;
  select array_agg(coalesce(rep_min || '-' || rep_max, 'none') order by position) into v_ranges
  from public.set_prescriptions where slot_id = current_setting('test.t_null')::uuid;
  if v_ranges is distinct from '{none,none,none}' then
    raise exception 'a timed slot whose bounds are null is overwritten: %', v_ranges;
  end if;
  select array_agg(coalesce(rep_min || '-' || rep_max, 'none') order by position) into v_ranges
  from public.set_prescriptions where slot_id = current_setting('test.t_four')::uuid;
  if v_ranges is distinct from '{8-12,8-12,8-12,8-12}' then
    raise exception 'a timed slot with 4 sets is overwritten: %', v_ranges;
  end if;
  select array_agg(coalesce(rep_min || '-' || rep_max, 'none') order by position) into v_ranges
  from public.set_prescriptions where slot_id = current_setting('test.t_rest')::uuid;
  if v_ranges is distinct from '{8-12,8-12,8-12}' then
    raise exception 'a timed slot with a rest of its own is overwritten: %', v_ranges;
  end if;
end $$;

rollback;
