-- Archived programs (docs/adr/0006-program-archive.md)
--
-- * programs.archived_at: null for a current program. An archived program is no longer offered for a
--   new session nor expected (home screen, reminders, adherence); its days, sessions and history stay.
--   Archiving and unarchiving are plain updates of that column, under the owner's row level security.
-- * profiles.active_program_id: the program whose next day is suggested. It must be one of the
--   user's own programs and not archived (it was only a foreign key until now).
-- * Archiving the active program moves active_program_id to the oldest other program not archived
--   (created_at, id), else to null.
-- No backfill: every existing program stays current.

alter table public.programs add column archived_at timestamptz;

comment on column public.programs.archived_at is
  'When the program was archived; null for a current program. An archived program is never the active one.';

-- Security invoker: what they read goes through row level security, so it must be the caller's.
-- private.setup_user and private.migrate_legacy (security definer) only point a profile at a program
-- of its own user that they have just created or converted, never archived.

create function private.check_active_program()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.active_program_id is not null
     and not exists (select 1 from public.programs p
                     where p.id = new.active_program_id
                       and p.owner_id = new.id
                       and p.archived_at is null) then
    raise exception 'The active program must be one of the user''s own programs, not archived'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger check_active_program before insert or update of active_program_id on public.profiles
  for each row execute function private.check_active_program();

create function private.move_active_program()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.profiles pr
  set active_program_id = (
    select p.id from public.programs p
    where p.owner_id = new.owner_id and p.archived_at is null and p.id <> new.id
    order by p.created_at, p.id
    limit 1)
  where pr.id = new.owner_id and pr.active_program_id = new.id;
  return null;
end;
$$;

create trigger move_active_program after update of archived_at on public.programs
  for each row when (old.archived_at is null and new.archived_at is not null)
  execute function private.move_active_program();

revoke execute on function private.check_active_program(), private.move_active_program()
  from public, anon, authenticated;
