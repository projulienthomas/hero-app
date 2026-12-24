-- A multiple choice indicator takes several choices (supabase/migrations/20261222090000_multiple_choice_entries.sql),
-- as the seed account: the entry is stored, and one with two kinds of value or none is refused. Run with
-- psql -v ON_ERROR_STOP=1 -f; everything is rolled back.
\set ON_ERROR_STOP 1

begin;

select id as uid from auth.users where email = 'test@hero.local' \gset
select set_config('request.jwt.claims',
                  json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
set local role authenticated;

insert into public.indicators (name, kind, choices, multiple)
values ('Indicateur choix multiples', 'choice', array['A', 'B', 'C'], true) returning id as ind \gset
select set_config('test.ind', :'ind', true);

insert into public.indicator_entries (indicator_id, entry_date, value_choices)
values (:'ind', '2026-01-05', array['A', 'C']);

do $$
declare
  v_ind uuid := current_setting('test.ind')::uuid;
begin
  if (select value_choices from public.indicator_entries where indicator_id = v_ind) <> array['A', 'C'] then
    raise exception 'the choices were not stored';
  end if;
  begin
    insert into public.indicator_entries (indicator_id, entry_date, value_number, value_choices)
    values (v_ind, '2026-01-06', 1, array['A']);
    raise exception using errcode = 'HR001', message = 'an entry with two kinds of value was stored';
  exception when check_violation then null;
  end;
  begin
    insert into public.indicator_entries (indicator_id, entry_date) values (v_ind, '2026-01-07');
    raise exception using errcode = 'HR001', message = 'an entry without a value was stored';
  exception when check_violation then null;
  end;
end $$;

rollback;
