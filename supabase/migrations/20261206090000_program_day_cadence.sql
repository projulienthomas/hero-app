-- How often a program day is meant to be done, and which indicators the home screen shows.
-- * program_days.cadence: 'free' (no expectation: the day comes in the program's rotation, as before),
--   'per_day' (cadence_count times every day) or 'per_week' (cadence_count times a week, Monday to
--   Sunday). cadence_count is set exactly when the cadence is not free.
-- * program_days.min_gap_hours: optional minimum delay between two sessions of the day, in real hours,
--   whatever the cadence (a free day can ask for 48 h between two sessions).
-- * indicators.pinned: an indicator shown on the home screen and the day-by-day view. The app keeps
--   it to two at most.
-- What is due today, the streak and the adherence are computed in the app (lib/pathway/), never here.
-- The app writes these columns with a plain update: the existing owner policies apply.

create type public.day_cadence as enum ('free', 'per_day', 'per_week');

alter table public.program_days
  add column cadence public.day_cadence not null default 'free',
  add column cadence_count smallint,
  add column min_gap_hours smallint check (min_gap_hours between 1 and 336),
  -- `is not null` in each branch: a check that evaluates to null would let the row through
  add constraint program_days_cadence_shape check (
    case cadence
      when 'free' then cadence_count is null
      when 'per_day' then cadence_count is not null and cadence_count between 1 and 12
      when 'per_week' then cadence_count is not null and cadence_count between 1 and 7
    end
  );

comment on column public.program_days.cadence is
  'free: no expectation; per_day / per_week: cadence_count sessions a day / a week (Monday to Sunday).';
comment on column public.program_days.min_gap_hours is
  'Minimum delay between two sessions of the day, in hours; null: none.';

alter table public.indicators add column pinned boolean not null default false;

comment on column public.indicators.pinned is
  'Shown on the home screen and the day-by-day view (two at most, kept by the app).';
