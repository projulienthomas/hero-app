# Import

Two imports bring a user's own data into the app, from **Réglages**:

- **Importer un parcours**: a JSON file describing indicators, movements, programs and pathways (this page), or a complete export of the app (same keys). Also opened from the Parcours screen.
- **Importer un journal**: a CSV of journal values, one line per day ([below](#journal-csv)).

Each screen takes a file chosen with the system picker (Files, iCloud Drive…) or text pasted into a field. Nothing is written before the file has been checked and its plan shown ("5 indicateurs à créer, 2 déjà présents…").

Files describing a real person's pathway are private data: keep them outside this repository. The repository only holds the neutral example [`import-example.json`](import-example.json), which uses every field described here and is checked by the unit tests (`lib/pathway/import.test.ts`).

Code: the shape is checked by `apps/mobile/lib/pathway/import.ts` (zod), names are resolved and the writes planned by `lib/pathway/import-plan.ts`, and written by `lib/queries/import-run.ts`. The export side is `lib/pathway/transfer.ts` and `lib/journal/export.ts`.

## The JSON file

```json
{
  "format": "hero-app.pathway",
  "version": 1,
  "description": "free text, ignored",
  "indicators": [],
  "movements": [],
  "programs": [],
  "pathways": []
}
```

| Key                                               | Required | Values                                                                                                  |
| ------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `format`                                          | yes      | `"hero-app.pathway"` (a file written for the import) or `"hero-app.export"` (the app's complete export) |
| `version`                                         | yes      | `1`                                                                                                     |
| `description`, `exported_at`                      | no       | ignored                                                                                                 |
| `indicators`, `movements`, `programs`, `pathways` | no       | lists, described below; each one may be missing                                                         |
| `journal`, `sessions`                             | no       | parts of the export, ignored (the journal is imported as a CSV)                                         |

General rules:

- **Unknown keys are refused**, at every level: a misspelt key would otherwise be silently lost. A key may be `null` or missing when it is optional; both mean "no value".
- **Everything is referenced by name**, never by id. Names are compared without case and outer spaces ("indicateur a" is "Indicateur A"). Inside one list, two items cannot share a name (two indicators, two days of a program, two stages of a pathway…).
- **Days** are calendar days written `AAAA-MM-JJ` (`"2026-10-15"`).
- **Nothing medical is interpreted**: the app stores the rules as written and applies them; texts (`label`, `note`) are shown as they are.

### `indicators`

What the user notes in the journal ([ADR-0003](adr/0003-journal-indicators.md)).

| Key               | Required                                 | Values                                                                                       |
| ----------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| `name`            | yes                                      | 1 to 60 characters, unique among the user's indicators                                       |
| `type`            | yes                                      | `scale` (a whole note), `number`, `yes_no`, `choice`                                         |
| `min`, `max`      | scale: no (default 0 and 10); number: no | scale: whole numbers, `max` > `min`, at most 20 apart. number: optional bounds               |
| `unit`            | no                                       | number only, up to 12 characters (`"min"`, `"h"`)                                            |
| `choices`         | choice: yes                              | 2 to 12 different texts                                                                      |
| `group`           | no                                       | up to 40 characters; indicators of a group are shown together                                |
| `cadence`         | no                                       | `daily` (default) or `weekly` (noted on the Monday of the week)                              |
| `lower_is_better` | no                                       | `true`, `false` or `null` (neither); only colors trends. Ignored for a choice                |
| `pinned`          | no                                       | `true`: shown on the home screen. Two at most: a third one is not pinned (a warning says so) |
| `archived`        | no                                       | `true`: created archived (export)                                                            |

### `movements`

Movements the file needs that may not exist yet. A movement named in a slot is looked up in this order: **the user's own movements**, then **the shared library by name**, then **the library by alias**, all without case. Only when none matches is a movement declared here **created as the user's own**. A movement declared here that already exists is reused as it is. A movement named in a slot that is neither found nor declared is an error.

| Key            | Required | Values                                                                            |
| -------------- | -------- | --------------------------------------------------------------------------------- |
| `name`         | yes      | 1 to 200 characters                                                               |
| `measure`      | no       | `reps` (default) or `duration` (a set's range is then in seconds)                 |
| `load_type`    | no       | `external` (default), `bodyweight_plus`, `assisted`, `none` (done without a load) |
| `unilateral`   | no       | `true`: one side at a time                                                        |
| `increment_kg` | no       | the load step, > 0                                                                |
| `notes`        | no       | free text                                                                         |

### `programs`

| Key        | Required | Values                                                                                                                |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `name`     | yes      | 1 to 200 characters                                                                                                   |
| `active`   | no       | in the export, the active program; ignored by the import (the active program is never changed)                        |
| `archived` | no       | `true`: a new program is created archived ([ADR-0006](adr/0006-program-archive.md)); an existing one is never changed |
| `days`     | yes      | at least one day                                                                                                      |

A **day**:

| Key       | Required | Values                                                                                                     |
| --------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `name`    | yes      | unique in the program                                                                                      |
| `cadence` | no       | missing: the day's cadence is left as it is (free for a new day). `null`: free. Otherwise an object, below |
| `slots`   | no       | the day's exercises, in order                                                                              |

A **cadence**: `kind` `free`, `per_day` (`count` 1 to 12 sessions a day) or `per_week` (`count` 1 to 7 sessions a week, Monday to Sunday); `free` has no `count`. `min_gap_hours` (1 to 336, optional): the minimum delay between two sessions of the day, whatever the kind.

A **slot**:

| Key                | Required | Values                                                                                                                                                                                 |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `movement`         | yes      | a movement's name (see `movements`)                                                                                                                                                    |
| `key_lift`         | no       | `true`: a key lift (warm-up ramp, trophies)                                                                                                                                            |
| `superset_group`   | no       | 1 to 100; slots of a day with the same number are done as a superset (two slots at least)                                                                                              |
| `progression_rule` | no       | `all_sets` (default), `per_set`, `manual`                                                                                                                                              |
| `rest_seconds`     | no       | rest after each set, ≥ 0                                                                                                                                                               |
| `rest_per_side`    | no       | `true`: a unilateral slot rests after each side                                                                                                                                        |
| `tempo`            | no       | free text, up to 40 characters                                                                                                                                                         |
| `note`             | no       | the slot's note, free text                                                                                                                                                             |
| `finisher`         | no       | `type` `drop_sets`, `cheat_reps`, `switch` or `mini_sets`; `count` 1 to 10; `load_step_kg` (drop sets, kg removed per drop); `rest_seconds`; `movement` (switch only, required for it) |
| `alternatives`     | no       | `[{ "movement": "…", "reason": "preference" \| "equipment" \| "pain" \| "stagnation" \| "connection" \| null }]`                                                                       |
| `sets`             | no       | 1 to 20 sets; missing: 3 sets of 8 to 12                                                                                                                                               |

A **set**: `rep_min`, `rep_max` (whole numbers ≥ 0, `rep_max` ≥ `rep_min`; seconds for a duration movement), `load_rule` (`same` by default, `percent`, `step`; the first set never has one), `load_value` (the percent or kg for `percent` / `step`, negative to go down), `rest_seconds` (overrides the slot's rest after this set), `label` (free text shown instead of a range).

### `pathways`

A pathway and its stages ([ADR-0004](adr/0004-pathways.md)). Pathways are created in the order of the file; the first one not archived is the main one.

| Key        | Required | Values                                                                                                                |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `name`     | yes      | 1 to 60 characters, unique among the user's pathways                                                                  |
| `note`     | no       | up to 4000 characters                                                                                                 |
| `position` | no       | 0 to 1000, for a new pathway only; missing: after the user's other pathways                                           |
| `archived` | no       | `true`: a new pathway is created archived                                                                             |
| `baseline` | no       | `{ "from": day, "to": day }`, `to` not before `from`: the period a criterion with `reference: "baseline"` compares to |
| `stages`   | yes      | the stages, in order (may be empty)                                                                                   |
| `watch`    | no       | watch rules of **every** stage                                                                                        |
| `history`  | no       | the transitions already made, in the order they happened                                                              |

A **stage**:

| Key             | Required | Values                                                                                                                                                                                                    |
| --------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | yes      | 1 to 60 characters, unique in the pathway                                                                                                                                                                 |
| `expected_days` | no       | 1 to 730: an indicative length, only displayed                                                                                                                                                            |
| `note`          | no       | up to 4000 characters                                                                                                                                                                                     |
| `days`          | no       | program days to do while the stage is current: `[{ "program": "…", "day": "…" }]`, from this file or already in the account. A program day linked to stages is only expected while one of them is current |
| `criteria`      | no       | criteria to move on, and groups (below)                                                                                                                                                                   |
| `watch`         | no       | watch rules of this stage                                                                                                                                                                                 |

#### Criteria

Each criterion has a `kind`, and only the keys of its kind. `label` (up to 200 characters) is optional, except for `manual`: the user's own words, shown with the criterion.

| `kind`      | Keys                                                                                                                                                                     | Meaning                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `indicator` | `indicator` (a name, not a `choice` indicator), `aggregate`, `comparator`, `threshold`, `window_days`, `min_entries`, and `reference`, `count_min`, `count_max` as below | `aggregate` over the last `window_days` days (1 to 180), compared by `comparator` to `threshold` |
| `sessions`  | `measure`, `day`, `count_min`, `threshold`, `window_days`                                                                                                                | done sessions of a program day (`day`) or of the stage's days (no `day`)                         |
| `min_days`  | `count_min` (1 to 730)                                                                                                                                                   | at least that many days in the stage (the day of entry counts as 1). Not allowed as a watch rule |
| `manual`    | `label` (required), `confirmed_on`                                                                                                                                       | a sentence the user confirms themselves; never checked by the app                                |
| `group`     | `min_met` (1 to 50), `label`, `criteria` (at least `min_met` criteria, no group inside)                                                                                  | at least `min_met` of these criteria must be met. Only in a stage's `criteria`                   |

`indicator` details:

- `aggregate`: `average`, `sum`, `min`, `max`, or `matching_days` (the days whose value satisfies the threshold, counted against `count_min` (1 to 180) and / or `count_max` (0 to 180), at least one of them, both within the window).
- `comparator`: `lte` (≤) or `gte` (≥). For a yes / no indicator, yes is 1 and no is 0.
- `min_entries`: 1 to `window_days`, the number of values needed before anything is concluded; fewer values give "not enough data", never a result.
- `reference`: `value` (default) or `baseline`: (average of the window) − (average of the baseline period) is compared to `threshold`. Needs `aggregate: "average"` and a `baseline` on the pathway.
- A weekly indicator is read over whole weeks: `window_days` must be a multiple of 7.
- `count_min` / `count_max` are only allowed with `matching_days`.

`sessions` details:

- `measure`: `sessions` (done sessions) or `active_days` (days with a done session), with `count_min` (1 to 730); or `adherence` (done sessions out of those the cadence expected, in percent) with `threshold` 1 to 100 and a `window_days`.
- `window_days` (1 to 180) is optional for `sessions` and `active_days`: missing, the count runs since the stage began.
- `day`: `{ "program": "…", "day": "…" }`, optional.

`confirmed_on` (a day, `manual` criteria only) is written by the export. It is applied only to a pathway the import creates; the app never confirms a criterion on its own.

Windows never reach back before the day the stage was entered.

#### Watch rules

Same kinds as criteria except `min_days` and `group`, plus **`action`** (required): `alert` (show the rule's `label`) or `retreat` (propose to step back to the previous stage). A `manual` watch rule is only displayed as a reminder. In a stage's `watch` it applies to that stage; in the pathway's `watch`, to every stage.

#### History

| Key              | Required                 | Values                                                         |
| ---------------- | ------------------------ | -------------------------------------------------------------- |
| `kind`           | yes                      | `start`, `advance`, `retreat`, `jump` (to any stage), `finish` |
| `stage`          | yes, except for `finish` | the name of a stage of this pathway (none for `finish`)        |
| `effective_on`   | yes                      | a day, not after today, not before the previous transition     |
| `proposed`       | no                       | `true` when the app had proposed it                            |
| `reason`, `note` | no                       | texts shown with the transition (2000 and 500 characters)      |

The current stage is the stage of the last transition. The history is applied **only to a pathway without any transition** (a new one, or one never started); otherwise it is left out with a warning.

## Idempotence: importing a file again

Importing the same file twice creates nothing the second time ("Rien à importer : tout est déjà dans ton compte"). By name:

- **Indicator** that exists: left as it is. A different `type` is an error that stops the import (a type never changes).
- **Movement** that exists (own or library): reused, left as it is.
- **Program** that exists: reused, archived or not; the import never archives, unarchives or makes it active. Its **days** that exist are left as they are, except their **cadence**, set to the file's when the file gives one. A day of the file missing from the program is created with its slots. A day that exists but has no exercise (an import cut short) gets the file's slots; one that has exercises keeps them (a warning says so).
- **Pathway** that exists: same id and position. Its name, note and baseline become the file's. **Stages are matched by name**: a matched stage keeps its id and takes the file's length, note, days, groups and criteria. **Criteria are replaced** by the file's; a criterion identical to a saved one keeps its id, so a confirmed manual criterion stays confirmed as long as its words do not change. Stages saved but missing from the file are **kept**, after the file's (a warning lists them): the import never deletes a stage. **Transitions are never changed.**
- **Journal values** are never touched by the JSON import.

The import is **not atomic**: steps are written one after the other (indicators, movements, programs, days, exercises, pathways, history). If one fails, the steps before it stay written and the screen says where it stopped; importing the same file again plans only what is missing.

## After the import

Once every step is written, the screen offers to follow what the import created, and does nothing until the user taps:

- for each program created and not archived: "Suivre « X » maintenant ?" with **Rendre actif**, which makes it the active program (its next day is then suggested on the home screen);
- for each pathway created without a `history`: **Commencer « Y »**, which opens the pathway, where "Commencer" starts it with a date.

A program or a pathway that already existed, or one created archived, is not offered.

## Errors

The file is checked in two passes, and nothing is written while an error remains:

1. **Shape**: types, allowed values, bounds, required and unknown keys, duplicate names. Some checks of a list item (a duplicate stage name, the order of the history) only run once the item's own keys are right.
2. **Names and rules**: every name must point to something in the file or in the account; a criterion is then checked against the database's rules (a weekly indicator read over whole weeks, a baseline that exists…).

Each error carries its path in the file, then a French message:

```
pathways[0].stages[2].criteria[1].window_days : doit être supérieur ou égal à 1
pathways[0].stages[0].criteria[0].indicator : indicateur inconnu « Indicateur Z » : ni dans ce fichier, ni dans ton journal
programs[0].days[1].slots[0].movement : mouvement inconnu « Mouvement X » : ni dans tes mouvements, ni dans la bibliothèque. Déclare-le dans « movements » pour le créer.
```

## The export reads back

The complete JSON export (Réglages → Exporter mes données) writes `format: "hero-app.export"`, `version: 1`, and `indicators`, `movements` (the user's own), `programs` and `pathways` (with their `history`) with the keys above. Imported into an empty account, it gives the same indicators, programs and pathways; imported into the account it came from, it plans nothing. It does not carry: the journal and the sessions (left out by the JSON import; the journal goes through the CSV), the user's settings for library movements, the active program, or which program a session belonged to.

A transition whose stage was deleted is exported under the stage's old name: such an export only reads back once that name is a stage again (or the transition removed from the file).

## Journal CSV

**Importer un journal** reads a CSV such as the app's own journal export:

- One header line, then one line per day. Empty lines are skipped.
- Separator: `;`, `,` or a tab, found on the header line. A UTF-8 byte order mark is accepted. Quotes as in RFC 4180 (`"a; b"`, `""` for a quote), CRLF or LF.
- The **date column** is the one named `date` (any case), or else the first column whose every value is a day. Days are `AAAA-MM-JJ` or `JJ/MM/AAAA`.
- Values: decimal comma or point (`7,5`), spaces inside numbers ignored; yes / no as `oui` / `non` (also `yes` / `no`, `true` / `false`, `vrai` / `faux`, and `1` / `0` for an indicator already yes / no); a choice by its text, any case.

For each other column the screen proposes, and the user can change:

- the **indicator of the same name** (any case), when there is one;
- otherwise **"Créer un indicateur"** with a guessed type: only yes / no words give yes / no; whole numbers from 0 to 10 a note from 0 to 10; other numbers a number; 2 to 12 different texts a choice. Values only on Mondays (four at least) suggest a weekly indicator. Name, type and frequency can be changed before importing;
- otherwise **"Ignorer"** (an empty column, or a free text with more than 12 different values).

Every value is checked against its indicator before anything is written (bounds, whole note, known choice, a day not in the future); refused values are listed with their line, column and reason and are not written. A weekly indicator's value goes on the Monday of its week; two different values for the same week are refused. An empty cell never clears a value. A value already noted the same way is skipped; one noted differently is kept ("Garder ce qui est déjà noté", the default) or replaced ("Remplacer").

Values are written in batches of 500, each an upsert on (indicator, day). Importing the same CSV again writes nothing; the app's own CSV export imported back changes nothing.
