-- Account deletion from the app (docs/adr/0009-account-deletion.md)
--
-- public.delete_account() deletes the signed-in user's account and everything they own, in one
-- transaction. It only ever deletes auth.uid(): it takes no parameter.
--
-- * auth.users: the row, and with it (Supabase's own cascades) identities, sessions, refresh tokens,
--   MFA factors and one-time tokens.
-- * public.profiles cascades to every table of the user: programs → program days → slots → set
--   prescriptions and alternatives; sessions → logged exercises → logged sets; their own movements and
--   movement_settings; trophies; indicators → entries; pathways → stages, stage days, criterion groups,
--   criteria, transitions; feedbacks (deleted, not anonymized: their foreign key already cascades);
--   the Mongo-era rows of the legacy schema (exercise types, sessions, exercise users and sets,
--   programs, program exercises and their alternatives).
-- * legacy.movement_map has no foreign key: the rows pointing at the user's movements or legacy
--   exercise types are deleted first.
-- * Shared library movements (owner null) and every other user's rows are untouched. Users upload
--   nothing to Storage (the only bucket, movement-images, is the library's, written by scripts).
--
-- The trophy triggers are deferred for the transaction: re-evaluating the trophies of rows being
-- deleted is useless work. The other triggers let the cascades through (a null active program, a
-- transition losing its stage). Before returning, every owner column of the public and legacy schemas
-- is checked: a row left for the user rolls the whole deletion back.
--
-- Calling it again once the account is gone (a retry after a lost answer) does nothing. An anonymous
-- call is refused.

create or replace function private.delete_account()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_column record;
  v_left boolean;
begin
  if v_uid is null then
    raise exception 'Only a signed-in user can delete their account' using errcode = '42501';
  end if;

  perform set_config('hero.defer_trophies', 'on', true);

  delete from legacy.movement_map mm
  where mm.movement_id in (select m.id from public.movements m where m.owner_id = v_uid)
     or mm.legacy_id in (select et.id from legacy.exercise_types et where et.owner_id = v_uid);

  delete from public.profiles where id = v_uid;
  delete from auth.users where id = v_uid;

  for v_column in
    select c.table_schema, c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema in ('public', 'legacy')
      and c.column_name in ('owner_id', 'user_id')
      and c.data_type = 'uuid'
  loop
    execute format('select exists (select 1 from %I.%I where %I = $1)',
                   v_column.table_schema, v_column.table_name, v_column.column_name)
      into v_left using v_uid;
    if v_left then
      raise exception 'Rows of the account are left in %.%', v_column.table_schema, v_column.table_name;
    end if;
  end loop;

  perform set_config('hero.defer_trophies', 'off', true);
end;
$$;

-- Security invoker, like the other RPCs: the security definer part lives in the private schema
create or replace function public.delete_account()
returns void language sql set search_path = '' as $$
  select private.delete_account();
$$;

comment on function public.delete_account() is
  'Deletes the signed-in user''s account and every row they own (docs/adr/0009-account-deletion.md).';

revoke execute on function private.delete_account() from public, anon;
grant execute on function private.delete_account() to authenticated;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
