-- Fewer questions in the journal, and dated reminders on a pathway.
--
-- * indicators.ask_from / ask_until (ADR-0003): an indicator only asked between two local days, both
--   included, either one optional. Outside them it is neither shown nor missing, as a conditional
--   indicator on the other days; the values already noted stay in the history.
-- * indicators.ask_on_session_day: an indicator only asked on the days with a session (done or in
--   progress). A third condition, like ask_after_program_day_id and ask_if_indicator_id: one at most.
-- * pathway_reminders (ADR-0004): a checkpoint written by the user, due `after_days` days after the
--   pathway's start (its first transition). Shown from that day on until the user marks it done
--   (done_on, their local day). Never read to decide anything: a pathway's stages and criteria ignore
--   them. Plain writes on one table, kept apart from save_pathway.
-- Every new column is nullable or defaults to what the app did before.

-- Indicators ---------------------------------------------------------------------------------------

alter table public.indicators
  add column ask_from date,
  add column ask_until date,
  add column ask_on_session_day boolean not null default false,
  add constraint indicators_ask_window check (
    ask_from is null or ask_until is null or ask_until >= ask_from
  ),
  drop constraint indicators_one_condition,
  add constraint indicators_one_condition check (
    num_nonnulls(ask_after_program_day_id, ask_if_indicator_id) + ask_on_session_day::int <= 1
    and ask_if_indicator_id is distinct from id
  );

comment on column public.indicators.ask_from is
  'Asked only from this local day on. Null: no start.';
comment on column public.indicators.ask_until is
  'Asked only up to this local day. Null: no end.';
comment on column public.indicators.ask_on_session_day is
  'Asked only on the days with at least one session.';

-- Pathway reminders --------------------------------------------------------------------------------

create table public.pathway_reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  pathway_id uuid not null references public.pathways (id) on delete cascade,
  -- Days after the pathway's start: 0 is the start day
  after_days integer not null check (after_days between 0 and 3650),
  label text not null check (length(trim(label)) between 1 and 80),
  note text check (length(note) <= 1000),
  -- The user's local day they marked it done; null while it is not
  done_on date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

comment on table public.pathway_reminders is
  'A dated checkpoint of a pathway (ADR-0004), due after_days after its start, shown until done.';

create index pathway_reminders_owner_idx on public.pathway_reminders (owner_id);
create index pathway_reminders_pathway_idx on public.pathway_reminders (pathway_id, after_days);

create trigger set_updated_at before update on public.pathway_reminders
  for each row execute function private.set_updated_at();

alter table public.pathway_reminders enable row level security;
create policy pathway_reminders_select_own on public.pathway_reminders for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pathway_reminders_insert_own on public.pathway_reminders for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_reminders_update_own on public.pathway_reminders for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.pathways p
                where p.id = pathway_id and p.owner_id = (select auth.uid()))
  );
create policy pathway_reminders_delete_own on public.pathway_reminders for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.pathway_reminders from anon;
grant select, insert, update, delete on public.pathway_reminders to authenticated;
