-- Routine express, cues, holds, distance, effort and feel.
-- * program_days.execution_mode: guided (the guided session, the default for every existing day) or quick
--   (the « Routine express »: a checklist, no body weight, no warm-up).
-- * slots.cues: the structured instructions of a slot, every key optional: setup, execution, feel, errors,
--   stop_rule, progression_note (strings). note stays the fallback. slots.effort_cap: the effort cap the user
--   wrote, 0-10, only displayed.
-- * set_prescriptions.hold_seconds: the hold of each rep (« 5 tenues de 5 s »), distance_m: a distance in meters.
-- * logged_sets.hold_seconds, distance_m, effort: what was held, covered and felt for a set.
-- * logged_exercises.effort (0-10) and feel: { pain?: 0-10, note?: text, other free keys }.
-- save_slot accepts cues and effort_cap (a key left out keeps the stored value) and hold_seconds / distance_m
-- on each set. save_exercise takes p_effort and p_feel and hold_seconds / distance_m / effort on each set.
-- Every new column is nullable or defaults to what the app did before.

create type public.execution_mode as enum ('guided', 'quick');

alter table public.program_days
  add column execution_mode public.execution_mode not null default 'guided';

alter table public.slots
  add column cues jsonb check (cues is null or jsonb_typeof(cues) = 'object'),
  add column effort_cap numeric check (effort_cap between 0 and 10);

alter table public.set_prescriptions
  add column hold_seconds integer check (hold_seconds between 1 and 3600),
  add column distance_m numeric check (distance_m > 0);

alter table public.logged_sets
  add column hold_seconds integer check (hold_seconds >= 0),
  add column distance_m numeric check (distance_m >= 0),
  add column effort numeric check (effort between 0 and 10);

alter table public.logged_exercises
  add column effort numeric check (effort between 0 and 10),
  add column feel jsonb check (feel is null or jsonb_typeof(feel) = 'object');

-- The known cue keys, trimmed; empty strings and unknown keys dropped; null when nothing is left.
create function private.clean_cues(p_cues jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select nullif(coalesce(jsonb_object_agg(k, left(trim(v), 4000)), '{}'::jsonb), '{}'::jsonb)
  from jsonb_each_text(case when jsonb_typeof(p_cues) = 'object' then p_cues else '{}'::jsonb end) as c(k, v)
  where k in ('setup', 'execution', 'feel', 'errors', 'stop_rule', 'progression_note')
    and jsonb_typeof(p_cues -> k) = 'string'
    and trim(v) <> '';
$$;

-- A feel: an object; pain a number from 0 to 10 when given, note a string of 500 characters at most.
create function private.valid_feel(p_feel jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_feel) = 'object'
    and case coalesce(jsonb_typeof(p_feel -> 'pain'), 'null')
          when 'number' then (p_feel ->> 'pain')::numeric between 0 and 10
          when 'null' then true
          else false
        end
    and case coalesce(jsonb_typeof(p_feel -> 'note'), 'null')
          when 'string' then length(p_feel ->> 'note') <= 500
          when 'null' then true
          else false
        end;
$$;

grant execute on function private.clean_cues(jsonb), private.valid_feel(jsonb) to authenticated;

create or replace function public.save_slot(p_slot_id uuid, p_slot jsonb, p_sets jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_day uuid;
  v_partner uuid := nullif(p_slot ->> 'superset_with', '')::uuid;
  v_group smallint;
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if not private.owns_slot(p_slot_id) then
    raise exception 'Slot not found' using errcode = 'P0002';
  end if;
  if p_slot is null or jsonb_typeof(p_slot) <> 'object' then
    raise exception 'Slot settings must be an object' using errcode = '22023';
  end if;
  if p_sets is null or jsonb_typeof(p_sets) <> 'array'
     or jsonb_array_length(p_sets) not between 1 and 20 then
    raise exception 'Between 1 and 20 sets are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_sets) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(jsonb_typeof(e -> 'rep_min'), 'null') not in ('number', 'null')
       or coalesce(jsonb_typeof(e -> 'rep_max'), 'null') not in ('number', 'null')
       or coalesce(jsonb_typeof(e -> 'load_value'), 'null') not in ('number', 'null')
       or coalesce(jsonb_typeof(e -> 'rest_seconds'), 'null') not in ('number', 'null')
       or coalesce(e ->> 'load_rule', 'same') not in ('none', 'same', 'percent', 'step')
       or (e ->> 'rep_min')::numeric < 0
       or (e ->> 'rep_min')::numeric <> trunc((e ->> 'rep_min')::numeric)
       or (e ->> 'rep_max')::numeric <> trunc((e ->> 'rep_max')::numeric)
       or (e ->> 'rep_max')::numeric < (e ->> 'rep_min')::numeric
       or (e ->> 'rest_seconds')::numeric < 0
  ) then
    raise exception 'Each set needs integer reps (min <= max), a valid load rule and a rest >= 0'
      using errcode = '22023';
  end if;
  -- Cast only once the type is known: SQL does not guarantee the order of or-ed checks
  if exists (
    select 1 from jsonb_array_elements(p_sets) e
    where case coalesce(jsonb_typeof(e -> 'hold_seconds'), 'null')
            when 'number' then (e ->> 'hold_seconds')::numeric <= 0
              or (e ->> 'hold_seconds')::numeric > 3600
              or (e ->> 'hold_seconds')::numeric <> trunc((e ->> 'hold_seconds')::numeric)
            when 'null' then false
            else true
          end
       or case coalesce(jsonb_typeof(e -> 'distance_m'), 'null')
            when 'number' then (e ->> 'distance_m')::numeric <= 0
              or (e ->> 'distance_m')::numeric > 1000000
            when 'null' then false
            else true
          end
  ) then
    raise exception 'A hold is a whole number of seconds (1-3600) and a distance a positive number of meters'
      using errcode = '22023';
  end if;
  if coalesce(p_slot ->> 'progression_rule', 'all_sets') not in ('per_set', 'all_sets', 'manual')
     or coalesce(jsonb_typeof(p_slot -> 'rest_seconds'), 'null') not in ('number', 'null')
     or (p_slot ->> 'rest_seconds')::numeric < 0 then
    raise exception 'Invalid progression rule or rest' using errcode = '22023';
  end if;

  -- Finisher: kind null removes it; a switch needs a movement the user can use
  if coalesce(p_slot ->> 'finisher_kind', 'drop_sets') not in ('drop_sets', 'cheat_reps', 'switch', 'mini_sets')
     or coalesce(jsonb_typeof(p_slot -> 'finisher_count'), 'null') not in ('number', 'null')
     or (p_slot ->> 'finisher_count')::numeric not between 1 and 10
     or coalesce(jsonb_typeof(p_slot -> 'finisher_load_step'), 'null') not in ('number', 'null')
     or (p_slot ->> 'finisher_load_step')::numeric < 0
     or coalesce(jsonb_typeof(p_slot -> 'finisher_rest_seconds'), 'null') not in ('number', 'null')
     or (p_slot ->> 'finisher_rest_seconds')::numeric < 0 then
    raise exception 'Invalid finisher' using errcode = '22023';
  end if;
  if p_slot ->> 'finisher_kind' = 'switch' and (
       nullif(p_slot ->> 'finisher_movement_id', '') is null
       or not private.can_use_movement((p_slot ->> 'finisher_movement_id')::uuid)) then
    raise exception 'A switch needs a movement to switch to' using errcode = '22023';
  end if;

  -- Cues and effort cap: a key left out keeps the stored value, null clears it
  if p_slot ? 'cues' and coalesce(jsonb_typeof(p_slot -> 'cues'), 'null') not in ('object', 'null') then
    raise exception 'Cues must be an object' using errcode = '22023';
  end if;
  if p_slot ? 'effort_cap' and (case coalesce(jsonb_typeof(p_slot -> 'effort_cap'), 'null')
       when 'number' then (p_slot ->> 'effort_cap')::numeric not between 0 and 10
       when 'null' then false
       else true
     end) then
    raise exception 'The effort cap is a number from 0 to 10' using errcode = '22023';
  end if;

  select program_day_id into v_day from public.slots where id = p_slot_id;

  if v_partner is not null then
    if v_partner = p_slot_id or not exists (
      select 1 from public.slots where id = v_partner and program_day_id = v_day
    ) then
      raise exception 'The superset partner must be another slot of the same day' using errcode = '22023';
    end if;
    select superset_group into v_group from public.slots where id = v_partner;
    if v_group is null then
      select coalesce(max(superset_group), 0) + 1 into v_group
      from public.slots where program_day_id = v_day;
      update public.slots set superset_group = v_group where id = v_partner;
    end if;
  end if;

  update public.slots
  set progression_rule = coalesce((p_slot ->> 'progression_rule')::public.progression_rule, progression_rule),
      rest_seconds = (p_slot ->> 'rest_seconds')::int,
      rest_per_side = coalesce((p_slot ->> 'rest_per_side')::boolean, false),
      is_key_lift = coalesce((p_slot ->> 'is_key_lift')::boolean, is_key_lift),
      tempo = nullif(trim(p_slot ->> 'tempo'), ''),
      note = nullif(trim(p_slot ->> 'note'), ''),
      superset_group = v_group,
      finisher_kind = (p_slot ->> 'finisher_kind')::public.finisher_kind,
      finisher_count = case when p_slot ->> 'finisher_kind' is null then null
                            else (p_slot ->> 'finisher_count')::smallint end,
      finisher_load_step = case when p_slot ->> 'finisher_kind' = 'drop_sets'
                                then (p_slot ->> 'finisher_load_step')::numeric end,
      finisher_rest_seconds = case when p_slot ->> 'finisher_kind' is null then null
                                   else (p_slot ->> 'finisher_rest_seconds')::int end,
      finisher_movement_id = case when p_slot ->> 'finisher_kind' = 'switch'
                                  then (p_slot ->> 'finisher_movement_id')::uuid end,
      cues = case when p_slot ? 'cues' then private.clean_cues(p_slot -> 'cues') else cues end,
      effort_cap = case when p_slot ? 'effort_cap' then (p_slot ->> 'effort_cap')::numeric else effort_cap end
  where id = p_slot_id;

  -- A superset needs two slots
  update public.slots s
  set superset_group = null
  where s.program_day_id = v_day
    and s.superset_group is not null
    and (select count(*) from public.slots o
         where o.program_day_id = v_day and o.superset_group = s.superset_group) = 1;

  delete from public.set_prescriptions where slot_id = p_slot_id;
  insert into public.set_prescriptions (slot_id, position, rep_min, rep_max, load_rule, load_value, rest_seconds, label,
                                        hold_seconds, distance_m)
  select p_slot_id, x.ord::int, (x.e ->> 'rep_min')::int, (x.e ->> 'rep_max')::int,
         case when x.ord = 1 then 'none' else coalesce(x.e ->> 'load_rule', 'same') end::public.load_rule,
         case when x.ord = 1 then null else (x.e ->> 'load_value')::numeric end,
         (x.e ->> 'rest_seconds')::int,
         nullif(trim(x.e ->> 'label'), ''),
         (x.e ->> 'hold_seconds')::int,
         (x.e ->> 'distance_m')::numeric
  from jsonb_array_elements(p_sets) with ordinality as x(e, ord);

  return p_slot_id;
end;
$$;

drop function public.save_exercise(uuid, jsonb, uuid, text, uuid, uuid);

create function public.save_exercise(
  p_movement_id uuid,
  p_sets jsonb,
  p_session_id uuid default null,
  p_comment text default null,
  p_id uuid default null,
  p_slot_id uuid default null,
  p_effort numeric default null,
  p_feel jsonb default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_before uuid[];
  v_new jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_comment is not null and length(p_comment) > 200 then
    raise exception 'Comment should be less than 200 characters' using errcode = '22001';
  end if;
  if p_sets is null or jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) = 0 then
    raise exception 'At least one set is required' using errcode = '22023';
  end if;
  if p_effort is not null and p_effort not between 0 and 10 then
    raise exception 'Effort is a number from 0 to 10' using errcode = '22023';
  end if;
  if p_feel is not null and not private.valid_feel(p_feel) then
    raise exception 'Feel must be an object: "pain" from 0 to 10, "note" up to 500 characters'
      using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_sets) e
    where case
            when jsonb_typeof(e) = 'object'
             and jsonb_typeof(e -> 'weight') = 'number'
             and jsonb_typeof(e -> 'reps') = 'number'
             and coalesce(jsonb_typeof(e -> 'completed_at'), 'string') in ('string', 'null')
            then (e ->> 'weight')::numeric < 0
              or (e ->> 'reps')::numeric < 0
              or (e ->> 'reps')::numeric <> trunc((e ->> 'reps')::numeric)
              or coalesce(e ->> 'kind', 'working') not in ('warmup', 'working', 'drop', 'cheat', 'switch', 'mini')
              or coalesce(e ->> 'side', 'left') not in ('left', 'right')
              or (e ->> 'completed_at') is not null and not pg_input_is_valid(e ->> 'completed_at', 'timestamptz')
              or coalesce(jsonb_typeof(e -> 'target_weight'), 'null') not in ('number', 'null')
              or (e ->> 'target_weight')::numeric < 0
              or coalesce(jsonb_typeof(e -> 'target_rep_min'), 'null') not in ('number', 'null')
              or coalesce(jsonb_typeof(e -> 'target_rep_max'), 'null') not in ('number', 'null')
              or coalesce(e ->> 'target_reason', 'increase') not in ('increase', 'repeat', 'derived', 'calibration')
              -- Cast only once the type is known: SQL does not guarantee the order of or-ed checks
              or case coalesce(jsonb_typeof(e -> 'duration_seconds'), 'null')
                   when 'number' then (e ->> 'duration_seconds')::numeric < 0
                     or (e ->> 'duration_seconds')::numeric <> trunc((e ->> 'duration_seconds')::numeric)
                   when 'null' then false
                   else true
                 end
              or case coalesce(jsonb_typeof(e -> 'hold_seconds'), 'null')
                   when 'number' then (e ->> 'hold_seconds')::numeric < 0
                     or (e ->> 'hold_seconds')::numeric <> trunc((e ->> 'hold_seconds')::numeric)
                   when 'null' then false
                   else true
                 end
              or case coalesce(jsonb_typeof(e -> 'distance_m'), 'null')
                   when 'number' then (e ->> 'distance_m')::numeric < 0
                   when 'null' then false
                   else true
                 end
              or case coalesce(jsonb_typeof(e -> 'effort'), 'null')
                   when 'number' then (e ->> 'effort')::numeric not between 0 and 10
                   when 'null' then false
                   else true
                 end
            else true
          end
  ) then
    raise exception 'Each set needs a numeric "weight" >= 0, an integer "reps" >= 0, a valid "kind", "side" and "completed_at"; "hold_seconds", "distance_m" >= 0 and "effort" from 0 to 10 when given'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(id), '{}') into v_before
  from public.trophies where owner_id = v_uid and achieved;

  if p_id is null then
    insert into public.logged_exercises (owner_id, movement_id, session_id, slot_id, comment, effort, feel)
    values (v_uid, p_movement_id, p_session_id, p_slot_id, p_comment, p_effort, nullif(p_feel, '{}'::jsonb))
    returning id into v_id;
  else
    -- Insert with the id the app chose, or update it. RLS keeps another user's row out of reach.
    insert into public.logged_exercises as le (id, owner_id, movement_id, session_id, slot_id, comment, effort, feel)
    values (p_id, v_uid, p_movement_id, p_session_id, p_slot_id, p_comment, p_effort, nullif(p_feel, '{}'::jsonb))
    on conflict (id) do update
    set movement_id = excluded.movement_id,
        session_id = coalesce(excluded.session_id, le.session_id),
        slot_id = coalesce(excluded.slot_id, le.slot_id),
        comment = excluded.comment,
        -- Left out (null), effort and feel keep what was stored: the guided session resends the sets
        -- after the feel was noted. An empty feel ({}) clears it.
        effort = coalesce(p_effort, le.effort),
        feel = case when p_feel is null then le.feel else nullif(p_feel, '{}'::jsonb) end
    where le.owner_id = v_uid
    returning id into v_id;
    if v_id is null then
      raise exception 'Exercise not found' using errcode = 'P0002';
    end if;
    delete from public.logged_sets where logged_exercise_id = v_id;
  end if;

  insert into public.logged_sets (logged_exercise_id, set_order, kind, weight, reps, side, completed_at,
                                  target_weight, target_rep_min, target_rep_max, target_reason, duration_seconds,
                                  hold_seconds, distance_m, effort)
  select v_id, x.ord::int, coalesce(x.e ->> 'kind', 'working')::public.set_kind,
         (x.e ->> 'weight')::numeric, (x.e ->> 'reps')::int, (x.e ->> 'side')::public.body_side,
         (x.e ->> 'completed_at')::timestamptz,
         (x.e ->> 'target_weight')::numeric, (x.e ->> 'target_rep_min')::int,
         (x.e ->> 'target_rep_max')::int, x.e ->> 'target_reason', (x.e ->> 'duration_seconds')::int,
         (x.e ->> 'hold_seconds')::int, (x.e ->> 'distance_m')::numeric, (x.e ->> 'effort')::numeric
  from jsonb_array_elements(p_sets) with ordinality as x(e, ord);

  select coalesce(jsonb_agg(to_jsonb(t) order by t.level), '[]'::jsonb) into v_new
  from public.trophies t
  where t.owner_id = v_uid and t.achieved and not (t.id = any (v_before));

  return jsonb_build_object('id', v_id, 'new_trophies', v_new);
end;
$$;

revoke execute on function public.save_exercise(uuid, jsonb, uuid, text, uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function public.save_exercise(uuid, jsonb, uuid, text, uuid, uuid, numeric, jsonb) to authenticated;
