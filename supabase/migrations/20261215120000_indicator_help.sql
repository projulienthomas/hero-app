-- Indicator help (ADR-0003): a short text the user writes to explain an indicator's name, shown
-- behind a discreet « i » next to the name wherever it is entered or read. The user's own words, like
-- the name: the app ships no text of its own. Null or blank: no help, no button.
--
-- Indicators are plain writes under their RLS policies: no RPC to extend.

alter table public.indicators
  add column help text check (length(help) between 1 and 500);

comment on column public.indicators.help is
  'The user''s own explanation of the indicator, 500 characters at most. Null: no help.';
