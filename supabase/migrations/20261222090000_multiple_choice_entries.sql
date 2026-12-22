-- A multiple choice entry (20261215110000_advanced_rules.sql) holds its value in value_choices only, but
-- the older check still wanted exactly one of value_number and value_text: every such entry was refused.
-- One value per entry, of any of the three kinds. Entries already stored all satisfy it: value_choices
-- could never be filled. The kind of value is still checked against the indicator by the trigger.
alter table public.indicator_entries
  drop constraint indicator_entries_one_value,
  add constraint indicator_entries_one_value
    check (num_nonnulls(value_number, value_text, value_choices) = 1);
