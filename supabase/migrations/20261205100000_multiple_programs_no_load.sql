-- Several programs side by side, and movements done without a load.
-- * create_program: a new program with its first day, in one transaction. The active program is not
--   changed: the app sets profiles.active_program_id when the user picks it.
-- * load_type 'none': a movement done without any load. Its sets are logged at 0 kg and progress on
--   their repetitions or seconds only; the app computes no load target for it.
-- * movement_settings.load_type: the user's load type for a library movement (library rows are shared
--   and read-only); null keeps the library value.
-- The new enum value is only added here, never used: Postgres refuses to use a value in the transaction
-- that adds it.

alter type public.load_type add value if not exists 'none';

alter table public.movement_settings
  add column load_type public.load_type;

comment on table public.movement_settings is
  'Per-user overrides of a library movement (unilateral, increment_kg, load_type); null keeps the library value.';

-- Security invoker: the row level security of programs and program_days applies
create function public.create_program(p_name text, p_day_name text)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_program_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 or length(trim(coalesce(p_day_name, ''))) = 0 then
    raise exception 'A program and its first day need a name' using errcode = '22023';
  end if;

  insert into public.programs (owner_id, name)
  values ((select auth.uid()), trim(p_name))
  returning id into v_program_id;

  insert into public.program_days (program_id, name, position)
  values (v_program_id, trim(p_day_name), 1);

  return v_program_id;
end;
$$;

revoke execute on function public.create_program(text, text) from public, anon;
grant execute on function public.create_program(text, text) to authenticated;
