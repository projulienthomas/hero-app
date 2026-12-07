---
status: accepted
---

# The journal is made of indicators the user defines, with one typed value per indicator and calendar day

Training numbers do not say how the lifter is doing between sessions. Users want to note a few things every day or every week (how they slept, how a joint feels, how much energy they have), see them over time, and take their data out of the app, for instance to hand it to a coach, a practitioner or a language model. What is worth noting differs for every user, and the app is generic: it cannot ship anyone's protocol.

We decide that a user defines their own indicators, that the journal stores one typed value per indicator and per calendar day, and that the whole account can be exported as files. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

## Shape

- **Indicators** (`indicators`). Owned by a user, with a `kind` that decides how a value is entered and stored: `scale` (a whole note between two bounds, 0 to 10 by default), `number` (a free number with a short unit and optional bounds), `yes_no`, `choice` (one value among a list). An indicator also has an optional group to display it with others, a cadence (`daily` or `weekly`), `lower_is_better` (null when neither direction is better; it only colors the trend), a position, and `archived_at`. Check constraints keep each kind coherent (a scale has whole bounds at most 20 apart, a choice has 2 to 12 choices). Names are unique per user, case-insensitive: values are exported under them.
- **Entries** (`indicator_entries`). `value_number` holds a scale, a number, and yes / no as 1 / 0; `value_text` holds a choice. Exactly one of the two is set. `(indicator_id, entry_date)` is unique: the app upserts on it, and clearing a value deletes the row. A trigger checks the value against the indicator as defined at that moment (bounds, whole note, known choice); entries written before an indicator was edited stay as they are.
- **The day is the user's local calendar day.** `entry_date` is a `date`, sent by the app as `yyyy-MM-dd` and never derived from a UTC timestamp, so a value noted late in the evening stays on its day in every time zone. The server only refuses a day more than one day ahead of the UTC day. A weekly indicator is noted on the Monday of its week.
- **Archive or delete.** Archiving removes an indicator from the entry screen and keeps its history in the charts and the export. Deleting removes its entries too (cascade), after a confirmation.
- **Neutral models only.** The app offers a few starting points when creating an indicator (pain, sleep, stress, energy). They are ordinary indicators the user renames and adjusts; nothing more specific is bundled.
- **Pure logic** in `apps/mobile/lib/journal/`, unit-tested in three time zones: day keys and weeks, validation of a value per kind, averages and weekly counts (a day without a value is absent, never a zero), the CSV and the JSON export. Data access is in `lib/queries/journal.ts` and `lib/queries/export.ts`.
- **Export.** Two files written to the device's cache and handed to the share sheet (`expo-file-system`, `expo-sharing`): a complete JSON (indicators, journal by day, programs, sessions with their sets) with readable keys, names instead of ids and a `description` of its own structure, and the journal as a CSV for a spreadsheet (one line per day, one column per indicator, semicolons, UTF-8 BOM, decimal commas, RFC 4180 quoting). Reads are paged: the API returns at most 1000 rows per request.

## Considered options

- **Fixed columns for one precise protocol** (a `daily_logs` table with a column per question). The quickest for a single user, but it puts one person's protocol in the schema, every new question is a migration, and it is exactly the content the app must not ship.
- **Free JSON** (one document per day, or a `jsonb` value per entry). Nothing to migrate, but no constraint on a value, no typed column to average or chart in SQL, and every reader has to guess the shape. Four kinds with typed columns cover what users note, and a fifth kind is one enum value and one constraint branch.
- **One entry table per kind.** Stricter typing, but four tables to read for one screen and no single uniqueness rule per day.
- **A timestamp instead of a calendar day.** It would need the user's time zone to group by day, and a trip or a daylight saving change would move past values to another day.
- **A share sheet with plain text** instead of files. No dependency to add, but a year of data does not fit a text share and cannot be opened in a spreadsheet.

## Consequences

- The journal is not available offline in this step: reading and writing need the server, and its queries are not in the device copy of ADR-0002. Without a connection the screen says so; a value that could not be written is shown with its error and goes back to what was saved.
- Changing an indicator's cadence keeps the entries already written at their dates: values noted daily on days other than a Monday are no longer shown in the weekly entry section, but stay in the charts and the export.
- Editing bounds or choices does not rewrite history: the charts list a removed choice after the current ones, and an old value can sit outside the new bounds.
- The share sheet needs the `expo-sharing` native module: a build made before it was added reports that sharing is unavailable instead of exporting.
- The export contains personal data in clear text. It is produced on the device at the user's request and goes where they send it; the app keeps no copy beyond the cache file.

## Note (import step)

- The complete JSON export now starts with `format: "hero-app.export"` and `version: 1`, adds the user's own `movements` and the `pathways` with their history, and uses for indicators, movements, programs and pathways the keys of the import file ([docs/IMPORT.md](../IMPORT.md)): an export reads back into an account (Réglages → Importer un parcours). The journal and the sessions it holds are not imported from it.
- The journal can be imported from a CSV (Réglages → Importer un journal): the app's own CSV, or a spreadsheet's with semicolons or commas, decimal commas and oui / non. Each column is matched to an indicator, a new one, or ignored; every value is checked against its indicator before anything is written, and the values are written in batches of upserts on `(indicator_id, entry_date)`, so importing the same file twice writes nothing the second time. An empty cell never clears a value.
- Choosing a file needs `expo-document-picker`, a native module: a build made before it was added says so, and pasting the file's text works in every build.

## Note (the export reads back whole)

- Decision: importing one's own complete export into an empty account restores everything it contains, and importing it again (or into the account it came from) writes nothing. The export becomes `version: 2`: a session carries its exact time (`date_time`, what the import matches it by), `started_at` / `ended_at`, a set its `completed_at`, the settings of library movements are in `movement_settings`, and a transition to a stage deleted since says `stage_deleted`. Version 1 still reads.
- The JSON import now writes the journal (the CSV import's rule: identical values skipped, a value noted differently kept or replaced as the user chooses, values that do not fit refused and listed), the settings of library movements the account has none for, and the sessions with their exercises through `save_exercise`, ten sessions per step; trophies follow from the sets. A transition to a deleted stage is left out with a warning, the next one coming from no stage. See [docs/IMPORT.md](../IMPORT.md).
- Ids are not carried across accounts: two accounts can hold the same export (one of them the original), so the import matches by natural keys (names, a value's indicator and day, a session's time) and generates new ids.
- Export files left in the cache hold the whole account: `clearExportFiles()` (`lib/share-file.ts`) deletes them, to call on sign-out and account deletion; the picker's copy of an imported file is deleted once read.
