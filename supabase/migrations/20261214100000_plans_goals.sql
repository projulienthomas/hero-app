-- Plans and goals (docs/adr/0011-plans.md)
--
-- * plans: what a user follows at a time, gathering programs, pathways, indicators and goals. A user
--   can own several; profiles.active_plan_id is the one the app shows. dashboard_config is read by
--   the app only (the home screen's layout); the database only keeps it an object.
-- * programs.plan_id, pathways.plan_id, indicators.plan_id: the plan an item belongs to. null: the
--   item belongs to no plan in particular and is shown with any plan (a program, a pathway or an
--   indicator created before plans, or outside any).
-- * goals: what a user aims at in a plan, short, medium or long term. target_kind says how the app
--   follows it: manual (only the user says it is reached, achieved_at), indicator and sessions (a
--   rule of the same shape as a pathway criterion, in target_config), stage (a stage of a pathway
--   reached). 'performance' is reserved: no evaluator reads it yet. target_config holds the rule with
--   the ids of what it reads; the app evaluates it (lib/goals/evaluate.ts), never the database.
--   achieved_at is only ever set by the user.
--
-- Backfill: each user with a program, a pathway or an indicator not archived and no plan yet gets one
-- plan, « Mon plan », holding them, made active. Run again, it creates no second plan.
--
-- Account deletion (private.delete_account) needs no change: plans and goals cascade from the profile
-- with everything else the user owns.

create type public.goal_horizon as enum ('short', 'medium', 'long');
create type public.goal_target_kind as enum ('manual', 'indicator', 'stage', 'sessions', 'performance');

-- Plans --------------------------------------------------------------------------------------------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  note text check (length(note) <= 4000),
  position integer not null default 0,
  dashboard_config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(dashboard_config) = 'object'),
  archived_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

comment on table public.plans is
  'What a user follows at a time (ADR-0011): programs, pathways, indicators and goals. The active one is profiles.active_plan_id.';
comment on column public.plans.dashboard_config is
  'The home screen''s layout for this plan, read by the app only.';

create index plans_owner_idx on public.plans (owner_id);
-- The key an import matches on, as pathway names
create unique index plans_owner_name_idx on public.plans (owner_id, lower(trim(name)));

create trigger set_updated_at before update on public.plans
  for each row execute function private.set_updated_at();

alter table public.profiles
  add column active_plan_id uuid references public.plans (id) on delete set null;

comment on column public.profiles.active_plan_id is
  'The plan the app shows. One of the user''s own plans, not archived.';

alter table public.programs
  add column plan_id uuid references public.plans (id) on delete set null;
alter table public.pathways
  add column plan_id uuid references public.plans (id) on delete set null;
alter table public.indicators
  add column plan_id uuid references public.plans (id) on delete set null;

comment on column public.programs.plan_id is 'The plan of the program; null: shown with any plan.';
comment on column public.pathways.plan_id is 'The plan of the pathway; null: shown with any plan.';
comment on column public.indicators.plan_id is 'The plan of the indicator; null: shown with any plan.';

create index programs_plan_idx on public.programs (plan_id);
create index pathways_plan_idx on public.pathways (plan_id);
create index indicators_plan_idx on public.indicators (plan_id);

-- Goals --------------------------------------------------------------------------------------------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete cascade,
  horizon public.goal_horizon not null,
  title text not null check (length(trim(title)) between 1 and 120),
  note text check (length(note) <= 4000),
  -- The user's local calendar day, shown; never read to decide anything
  target_date date,
  target_kind public.goal_target_kind not null default 'manual',
  target_config jsonb not null default '{}'::jsonb,
  -- Set by the user only, never by the app on its own
  achieved_at timestamptz,
  position integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  -- The keys each kind needs; the app checks the values (lib/goals/target.ts)
  constraint goals_target_shape check (
    jsonb_typeof(target_config) = 'object'
    and case target_kind
      when 'manual' then target_config = '{}'::jsonb
      when 'indicator' then
        target_config ?& array['indicator_id', 'aggregate', 'comparator', 'threshold', 'window_days', 'min_entries']
      when 'sessions' then target_config ? 'session_measure'
      when 'stage' then target_config ?& array['pathway_id', 'stage_id']
      when 'performance' then true
    end
  )
);

comment on table public.goals is
  'A short, medium or long term goal of a plan (ADR-0011). Evaluated in the app; achieved_at is set by the user.';

create index goals_owner_idx on public.goals (owner_id);
create index goals_plan_idx on public.goals (plan_id);
-- The key an import matches on
create unique index goals_plan_title_idx on public.goals (plan_id, lower(trim(title)));

create trigger set_updated_at before update on public.goals
  for each row execute function private.set_updated_at();

-- Coherence across rows ----------------------------------------------------------------------------
-- Security invoker: what they read goes through row level security, so it must be the caller's.

-- A program, a pathway, an indicator or a goal only belongs to a plan of its own user
create function private.check_plan_link()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.plan_id is not null
     and (tg_op = 'INSERT' or new.plan_id is distinct from old.plan_id)
     and not exists (select 1 from public.plans p
                     where p.id = new.plan_id and p.owner_id = new.owner_id) then
    raise exception 'Unknown plan' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_plan_link before insert or update of plan_id on public.programs
  for each row execute function private.check_plan_link();
create trigger check_plan_link before insert or update of plan_id on public.pathways
  for each row execute function private.check_plan_link();
create trigger check_plan_link before insert or update of plan_id on public.indicators
  for each row execute function private.check_plan_link();
create trigger check_plan_link before insert or update of plan_id on public.goals
  for each row execute function private.check_plan_link();

-- The active plan is one of the user's own plans, not archived (as the active program, ADR-0006)
create function private.check_active_plan()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.active_plan_id is not null
     and not exists (select 1 from public.plans p
                     where p.id = new.active_plan_id
                       and p.owner_id = new.id
                       and p.archived_at is null) then
    raise exception 'The active plan must be one of the user''s own plans, not archived'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger check_active_plan before insert or update of active_plan_id on public.profiles
  for each row execute function private.check_active_plan();

-- Archiving the active plan moves active_plan_id to the first other plan not archived, else to null
create function private.move_active_plan()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.profiles pr
  set active_plan_id = (
    select p.id from public.plans p
    where p.owner_id = new.owner_id and p.archived_at is null and p.id <> new.id
    order by p.position, p.created_at, p.id
    limit 1)
  where pr.id = new.owner_id and pr.active_plan_id = new.id;
  return null;
end;
$$;

create trigger move_active_plan after update of archived_at on public.plans
  for each row when (old.archived_at is null and new.archived_at is not null)
  execute function private.move_active_plan();

revoke execute on function private.check_plan_link(), private.check_active_plan(),
  private.move_active_plan() from public, anon, authenticated;

-- Row level security -------------------------------------------------------------------------------
alter table public.plans enable row level security;

create policy plans_select_own on public.plans for select to authenticated
  using (owner_id = (select auth.uid()));
create policy plans_insert_own on public.plans for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy plans_update_own on public.plans for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy plans_delete_own on public.plans for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.goals enable row level security;

create policy goals_select_own on public.goals for select to authenticated
  using (owner_id = (select auth.uid()));
create policy goals_insert_own on public.goals for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.plans p
                where p.id = plan_id and p.owner_id = (select auth.uid()))
  );
create policy goals_update_own on public.goals for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.plans p
                where p.id = plan_id and p.owner_id = (select auth.uid()))
  );
create policy goals_delete_own on public.goals for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Backfill -----------------------------------------------------------------------------------------
-- One plan for each user who has something current and no plan yet
insert into public.plans (owner_id, name)
select pr.id, 'Mon plan'
from public.profiles pr
where not exists (select 1 from public.plans p where p.owner_id = pr.id)
  and (exists (select 1 from public.programs x where x.owner_id = pr.id and x.archived_at is null)
       or exists (select 1 from public.pathways x where x.owner_id = pr.id and x.archived_at is null)
       or exists (select 1 from public.indicators x where x.owner_id = pr.id and x.archived_at is null));

-- Its current items join it when they belong to no plan yet; the user's only plan is then active
with only_plan as (
  select p.owner_id, (array_agg(p.id order by p.created_at, p.id))[1] as plan_id
  from public.plans p
  group by p.owner_id
  having count(*) = 1
)
update public.programs x set plan_id = o.plan_id
from only_plan o
where x.owner_id = o.owner_id and x.plan_id is null and x.archived_at is null;

with only_plan as (
  select p.owner_id, (array_agg(p.id order by p.created_at, p.id))[1] as plan_id
  from public.plans p
  group by p.owner_id
  having count(*) = 1
)
update public.pathways x set plan_id = o.plan_id
from only_plan o
where x.owner_id = o.owner_id and x.plan_id is null and x.archived_at is null;

with only_plan as (
  select p.owner_id, (array_agg(p.id order by p.created_at, p.id))[1] as plan_id
  from public.plans p
  group by p.owner_id
  having count(*) = 1
)
update public.indicators x set plan_id = o.plan_id
from only_plan o
where x.owner_id = o.owner_id and x.plan_id is null and x.archived_at is null;

update public.profiles pr set active_plan_id = p.id
from public.plans p
where p.owner_id = pr.id and pr.active_plan_id is null and p.archived_at is null
  and (select count(*) from public.plans q where q.owner_id = pr.id) = 1;
