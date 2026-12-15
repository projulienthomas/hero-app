# Import

Two imports bring a user's own data into the app, from **Réglages**:

- **Importer des données**: a JSON file describing indicators, movements, programs and pathways (this page), or a complete export of the app (same keys), which also brings back the journal, the settings of library movements and the sessions with their sets. Also opened from the Parcours screen.
- **Importer un journal**: a CSV of journal values, one line per day ([below](#journal-csv)).

Each screen takes a file chosen with the system picker (Files, iCloud Drive…) or text pasted into a field; the JSON picker only offers JSON files, the CSV picker CSV and plain text. The picker's copy of the file is deleted once read. Nothing is written before the file has been checked and its plan shown, per kind, with what is already there ("Indicateurs : 5 à créer, 2 déjà présents", "Séances : 120 à créer (480 exercices avec leurs séries), 3 déjà présentes"…).

Files describing a real person's pathway are private data: keep them outside this repository. The repository only holds the neutral example [`import-example.json`](import-example.json), which uses every field of a file written for the import (version 1, still read) and is checked by the unit tests (`lib/pathway/import.test.ts`); what the export adds is covered by `lib/import/full-export.test.ts`.

Code: the shape is checked by `apps/mobile/lib/pathway/import.ts` (zod), names are resolved and the writes planned by `lib/pathway/import-plan.ts` (the journal, the settings and the sessions of an export by `lib/import/records-plan.ts`), and written by `lib/queries/import-run.ts`. The export side is `lib/pathway/transfer.ts`, `lib/journal/export.ts` and `lib/queries/export-rows.ts`. Tests: `lib/pathway/import.test.ts`, and `lib/import/full-export.test.ts` for an export read back into an empty account and into itself.

## The JSON file

```json
{
  "format": "hero-app.pathway",
  "version": 4,
  "description": "free text, ignored",
  "places": [],
  "plans": [],
  "indicators": [],
  "movements": [],
  "programs": [],
  "pathways": []
}
```

| Key                                               | Required | Values                                                                                                  |
| ------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `format`                                          | yes      | `"hero-app.pathway"` (a file written for the import) or `"hero-app.export"` (the app's complete export) |
| `version`                                         | yes      | `1`, `2`, `3` or `4` (see [Versions](#versions))                                                        |
| `description`, `exported_at`                      | no       | ignored                                                                                                 |
| `indicators`, `movements`, `programs`, `pathways` | no       | lists, described below; each one may be missing                                                         |
| `plans`                                           | no       | plans and their goals, [below](#plans)                                                                  |
| `places`                                          | no       | where the user trains and the equipment there, [below](#places)                                         |
| `journal`, `movement_settings`, `sessions`        | no       | what the complete export adds, [below](#what-the-export-adds); a file written by hand may use them too  |

General rules:

- **Unknown keys are refused**, at every level: a misspelt key would otherwise be silently lost. A key may be `null` or missing when it is optional; both mean "no value".
- **Everything is referenced by name**, never by id. Names are compared without case and outer spaces ("indicateur a" is "Indicateur A"). Inside one list, two items cannot share a name (two indicators, two days of a program, two stages of a pathway…).
- **Days** are calendar days written `AAAA-MM-JJ` (`"2026-10-15"`).
- **Nothing medical is interpreted**: the app stores the rules as written and applies them; texts (`label`, `note`) are shown as they are.

### `indicators`

What the user notes in the journal ([ADR-0003](adr/0003-journal-indicators.md)).

| Key               | Required                                 | Values                                                                                                            |
| ----------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `name`            | yes                                      | 1 to 60 characters, unique among the user's indicators                                                            |
| `type`            | yes                                      | `scale` (a whole note), `number`, `yes_no`, `choice`                                                              |
| `min`, `max`      | scale: no (default 0 and 10); number: no | scale: whole numbers, `max` > `min`, at most 20 apart. number: optional bounds                                    |
| `unit`            | no                                       | number only, up to 12 characters (`"min"`, `"h"`)                                                                 |
| `choices`         | choice: yes                              | 2 to 12 different texts, trimmed; an empty one is dropped, two alike (any case) are refused                       |
| `group`           | no                                       | up to 40 characters; indicators of a group are shown together                                                     |
| `cadence`         | no                                       | `daily` (default), `weekly` (noted on the Monday of the week) or `periodic` (a check noted every `interval_days`) |
| `interval_days`   | periodic: yes                            | 2 to 365 days between two checks; only with `periodic`. A periodic indicator is never late and never reminded     |
| `lower_is_better` | no                                       | `true`, `false` or `null` (neither); only colors trends. Ignored for a choice                                     |
| `pinned`          | no                                       | `true`: pinned, shown first in Progrès → Synthèse. Two at most: a third one is not pinned (a warning says so) |
| `archived`        | no                                       | `true`: created archived (export), and then never pinned                                                          |
| `plan`            | no                                       | the name of its [plan](#plans); missing: in no plan, shown with every plan                                        |
| `multiple`        | no                                       | choice only: `true`, several choices can be noted the same day (a list in the `journal`)                          |
| `ask_after`       | no                                       | `{ "program": "…", "day": "…" }`: asked only on the days a session of that program day was done                    |
| `ask_if`          | no                                       | the name of a yes / no indicator: asked only on the days it is « oui ». Never with `ask_after`, never itself      |
| `ask_on_session_day` | no                                    | `true`: asked only on the days with a session, done or in progress. One condition at most; never `periodic`       |
| `ask_from`, `ask_until` | no                                 | days, each optional, `ask_until` not before `ask_from`: asked only between them, both included                   |
| `help`            | no                                       | up to 500 characters: the user's own explanation of the name, opened by the « i » next to it. Empty: no help     |

A conditional indicator (`ask_after`, `ask_on_session_day` or `ask_if`) is neither shown nor missing on the other days. An indicator with a period (`ask_from`, `ask_until`) is neither shown nor missing before or after it, whatever its cadence (a weekly one: the day shown is compared, not its Monday); its values stay in the history, and a value noted outside the period keeps it shown on that day. A condition and a period combine: both must hold. They are only set on an indicator the import creates; an existing indicator keeps its own.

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
| `plan`     | no       | the name of its [plan](#plans); missing: in no plan                                                                   |
| `days`     | yes      | at least one day                                                                                                      |

A **day**:

| Key       | Required | Values                                                                                                     |
| --------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `name`    | yes      | unique in the program                                                                                      |
| `cadence` | no       | missing: the day's cadence is left as it is (free for a new day). `null`: free. Otherwise an object, below |
| `mode`    | no       | `quick`: the day is done as a « Routine express » (a checklist); `guided` or missing: a guided session     |
| `slots`   | no       | the day's exercises, in order                                                                              |

A **cadence**: `kind` `free`, `per_day` (`count` 1 to 12 sessions a day) or `per_week` (`count` 1 to 7 sessions a week, Monday to Sunday); `free` has no `count`. `min_gap_hours` (1 to 336, optional): the minimum delay between two sessions of the day, whatever the kind.

A **slot**:

| Key                | Required | Values                                                                                                                                                                                 |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `movement`         | yes      | a movement's name (see `movements`)                                                                                                                                                    |
| `key_lift`         | no       | `true`: a key lift (warm-up ramp, trophies)                                                                                                                                            |
| `superset_group`   | no       | 1 to 100; slots of a day with the same number are done as a superset (two slots at least)                                                                                              |
| `progression_rule` | no       | `all_sets` (default), `per_set`, `manual`, `volume_then_load` (reps up to the top of the range, then the load), `duration` (seconds held, raised by `progression_step`)                |
| `progression_step` | no       | `duration` only: seconds added once every set held its target, more than 0 and at most 600 (5 when missing)                                                                            |
| `rest_seconds`     | no       | rest after each set, ≥ 0                                                                                                                                                               |
| `rest_per_side`    | no       | `true`: a unilateral slot rests after each side                                                                                                                                        |
| `tempo`            | no       | free text, up to 40 characters                                                                                                                                                         |
| `note`             | no       | the slot's note, free text                                                                                                                                                             |
| `cues`             | no       | the « Consignes »: `setup`, `execution`, `feel`, `errors`, `stop_rule`, `progression_note`, each a text up to 4000 characters, all optional                                            |
| `effort_cap`       | no       | the effort cap the user wrote, 0 to 10, only displayed                                                                                                                                 |
| `tolerance`        | no       | the effort **tolerance**: `pain_max` (0 to 10), `recovery_minutes` (1 to 1440), `next_day` (`true`: not stronger the next day), `consequence` (the user's words, up to 500 characters, shown as written when it is exceeded); other keys are refused |
| `finisher`         | no       | `type` `drop_sets`, `cheat_reps`, `switch` or `mini_sets`; `count` 1 to 10; `load_step_kg` (drop sets, kg removed per drop); `rest_seconds`; `movement` (switch only, required for it) |
| `alternatives`     | no       | `[{ "movement": "…", "reason": "preference" \| "equipment" \| "pain" \| "stagnation" \| "connection" \| null }]`, each with its own dose if it has one (below)                       |
| `sets`             | no       | 1 to 20 sets; missing: 3 sets of 8 to 12                                                                                                                                               |

A **set**: `rep_min`, `rep_max` (whole numbers ≥ 0, `rep_max` ≥ `rep_min`; seconds for a duration movement), `load_rule` (`same` by default, `percent`, `step`; the first set never has one), `load_value` (the percent or kg for `percent` / `step`, negative to go down), `rest_seconds` (overrides the slot's rest after this set), `label` (free text shown instead of a range), `hold_seconds` (the **tenue** of each rep, 1 to 3600 seconds: `{ "rep_min": 5, "rep_max": 5, "hold_seconds": 5 }` reads « 5 tenues de 5 s »), `distance_m` (a distance in meters, > 0, shown instead of the reps).

### `pathways`

A pathway and its stages ([ADR-0004](adr/0004-pathways.md)). Pathways are created in the order of the file; the first one not archived is the main one.

| Key        | Required | Values                                                                                                                |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `name`     | yes      | 1 to 60 characters, unique among the user's pathways                                                                  |
| `note`     | no       | up to 4000 characters                                                                                                 |
| `position` | no       | 0 to 1000, for a new pathway only; missing: after the user's other pathways                                           |
| `archived` | no       | `true`: a new pathway is created archived                                                                             |
| `plan`     | no       | the name of its [plan](#plans); missing: in no plan                                                                   |
| `baseline` | no       | `{ "from": day, "to": day }`, `to` not before `from`: the period a criterion with `reference: "baseline"` compares to |
| `stages`   | yes      | the stages, in order (may be empty)                                                                                   |
| `watch`    | no       | watch rules of **every** stage                                                                                        |
| `history`  | no       | the transitions already made, in the order they happened                                                              |
| `reminders` | no      | dated reminders (below)                                                                                               |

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

| `kind`        | Keys                                                                                                                                                                     | Meaning                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `indicator`   | `indicator` (a name, not a `choice` indicator), `aggregate`, `comparator`, `threshold`, `window_days`, `min_entries`, and `reference`, `count_min`, `count_max` as below | `aggregate` over the last `window_days` days (1 to 180), compared by `comparator` to `threshold` |
| `sessions`    | `measure`, `day`, `count_min`, `threshold`, `window_days`                                                                                                                | done sessions of a program day (`day`) or of the stage's days (no `day`)                         |
| `min_days`    | `count_min` (1 to 730)                                                                                                                                                   | at least that many days in the stage (the day of entry counts as 1). Not allowed as a watch rule |
| `performance` | `movement`, `measure`, `sets`, `reps`, `weight`, `seconds`, `window_days`, as below                                                                                      | one session holds `sets` sets of `movement` that reach the target. Not allowed as a watch rule   |
| `manual`      | `label` (required), `confirmed_on`                                                                                                                                       | a sentence the user confirms themselves; never checked by the app                                |
| `episode`     | `rules`, `indicator`, `aggregate`, `window_days`, `min_entries`, `count_min`, `count_max`, as below                                                                      | **episode days** over the last `window_days` days, as below                                      |
| `group`       | `min_met` (1 to 50), `label`, `criteria` (at least `min_met` criteria, no group inside)                                                                                  | at least `min_met` of these criteria must be met (`1`: « A ou B »). Only in a stage's `criteria` |

`indicator` details:

- `aggregate`: `average`, `sum`, `min`, `max`, `matching_days` (the days whose value satisfies the threshold, counted against `count_min` (1 to 180) and / or `count_max` (0 to 180), at least one of them, both within the window), or `consecutive_days` (the threshold must hold `count_min` days in a row, within the window; a day without a value breaks the run).
- `comparator`: `lte` (≤) or `gte` (≥). For a yes / no indicator, yes is 1 and no is 0.
- `min_entries`: 1 to `window_days`, the number of values needed before anything is concluded; fewer values give "not enough data", never a result.
- `reference`: `value` (default) or `baseline`: (average of the window) − (the reference) is compared to `threshold`; with `consecutive_days`, each day's value − the reference of that day. Needs `aggregate` `average` or `consecutive_days`, and a `baseline` on the pathway unless `reference_days` is given.
- `reference_days` (2 to 180): a **rolling reference**, the values of the `reference_days` days before the window (before each day with `consecutive_days`) instead of the pathway's period. `reference_stat`: `mean` (default) or `median`. `exclude_indicator`: the name of a yes / no indicator; the days it is « oui » are left out of the reference. These three only with `reference: "baseline"`.
- `reference_offset_days` (1 to 180), only with `reference_days`: the rolling reference is read that many days further back, leaving a gap before the window. With `window_days: 7`, `reference_days: 14` and `reference_offset_days: 7`, the last 7 days are compared to days 15 to 28 before today.
- `reference_cap`: `{ "baseline_plus": 1 }`, only with `reference_days` and a `baseline` on the pathway: the reference used is the **lower** of the rolling reference and the mean of the pathway's period plus `baseline_plus`, so a slow rise does not lift the reference. Without any value over the pathway's period, the rolling reference alone. The days `exclude_indicator` marks are left out of both.
- `end_comparator`, `end_threshold`, `end_count` (1 to 180), all three or none, only with `consecutive_days`: the state started by the days in a row lasts until this end condition held `end_count` days in a row. Without them, it ends the first day the threshold no longer holds.
- `reference_mode`: with `reference: "baseline"` only, `absolute` (default: the difference in the indicator's unit) or `percent` (the difference divided by the baseline average, in %: `-30` with `lte` reads "30 % lower or more"). A baseline average of 0 gives "not enough data".
- A weekly indicator is read over whole weeks: `window_days` must be a multiple of 7.
- `count_min` / `count_max` are only allowed with `matching_days`; `consecutive_days` takes `count_min` only.

`sessions` details:

- `measure`: `sessions` (done sessions) or `active_days` (days with a done session), with `count_min` (1 to 730); or `adherence` (done sessions out of those the cadence expected, in percent) with `threshold` 1 to 100 and a `window_days`.
- `window_days` (1 to 180) is optional for `sessions` and `active_days`: missing, the count runs since the stage began.
- `day`: `{ "program": "…", "day": "…" }`, optional.

`performance` details:

- `movement`: a movement's name, own or of the library, resolved as for slots. Only working sets count; for a movement done one side at a time, the left side (or the right one when only it was logged).
- `measure`: `reps` with `reps` (1 to 1000), `duration` with `seconds` (1 to 86400, no `reps`), or `weight` with `weight` (kg). `weight` (0 to 1000) is also optional with `reps` or `duration`: only sets at that load or more count.
- `sets`: 1 to 20 (1 when missing), the sets of one session that must reach the target.
- `window_days` (1 to 180) is optional: missing, every session since the stage began counts.
- `within_tolerance`: `true`, only a session whose ressenti stays within its slot's tolerance counts (every limit answered, none exceeded).
- The app shows the best session as the current value ("Actuel : 3×18 sur 3×20"), without judging it.

`episode` details:

- An **episode day** is a day on which one of the watch rules named in `rules` was triggered (each evaluated as of that day, with its own window), or on which the yes / no indicator `indicator` is « oui ». At least one of `rules` and `indicator` is given.
- `rules`: the `label` of watch rules of the **same pathway** (of a stage or of the whole pathway) that read an `indicator`; each label must match exactly one of them (any case). A rule that is itself an `episode`, or a `sessions` or `manual` rule, cannot be named.
- `aggregate`: `matching_days` (the episode days, counted against `count_min` (1 to 180) and / or `count_max` (0 to 180); `count_max: 0` reads « no episode day »), `consecutive_days` (the current episode lasts at least `count_min` days in a row, counted up to the last day with something noted, so a day not noted yet does not end it) or `starts` (at least `count_min` episodes began in the window: an episode day after a day that was not one). `count_max` only with `matching_days`.
- `min_entries`: 1 to `window_days`, the days with something noted (a value of `indicator` or of the indicator of a named rule) needed before anything is concluded; fewer give "not enough data".
- As a watch rule, with `action` `retreat`: « an episode of more than 3 days » is `consecutive_days` with `count_min: 4`; « 3 episodes in 4 weeks » is `starts` with `count_min: 3` and `window_days: 28`.

`confirmed_on` (a day, `manual` criteria only) is written by the export. It is applied only to a criterion the import creates; the app never confirms a criterion on its own.

Windows never reach back before the day the stage was entered.

#### Watch rules

Same kinds as criteria except `min_days` and `group`, plus **`action`** (required): `alert` (show the rule's `label`) or `retreat` (propose to step back to the previous stage). A `manual` watch rule is only displayed as a reminder. In a stage's `watch` it applies to that stage; in the pathway's `watch`, to every stage.

#### History

| Key              | Required                 | Values                                                         |
| ---------------- | ------------------------ | -------------------------------------------------------------- |
| `kind`           | yes                      | `start`, `advance`, `retreat`, `jump` (to any stage), `finish` |
| `stage`          | yes, except for `finish` | the name of a stage of this pathway (none for `finish`)        |
| `stage_deleted`  | no                       | `true` (written by the export): the stage was deleted since    |
| `effective_on`   | yes                      | a day, not after today, not before the previous transition     |
| `proposed`       | no                       | `true` when the app had proposed it                            |
| `reason`, `note` | no                       | texts shown with the transition (2000 and 500 characters)      |

The current stage is the stage of the last transition. The history is applied **only to a pathway without any transition** (a new one, or one never started); otherwise it is left out with a warning.

#### Reminders

A checkpoint the user wants shown at the right time ("Bilan"), counted from the pathway's start (its first transition). From its day on, it stands on the pathway screen and in « Mon parcours » on the home screen until the user marks it done; the pathway screen also lists those to come. A reminder is never read to decide anything.

| Key          | Required | Values                                                                                  |
| ------------ | -------- | --------------------------------------------------------------------------------------- |
| `after_days` | yes      | 0 to 3650: due that many days after the start (0: the start day, « Jour 1 » on screen) |
| `label`      | yes      | 1 to 80 characters                                                                      |
| `note`       | no       | up to 1000 characters                                                                   |
| `done_on`    | no       | a day (written by the export): the day the user marked it done                          |

**A transition to a deleted stage.** The database keeps a transition whose stage was deleted, with the stage's name, but refuses to write one without its stage. Such a transition is **left out**, with a warning ("Historique de « Parcours A » : 2 passages vers une étape supprimée (« Étape 2 ») ne sont pas repris."), and the next one comes from no stage, as in the account the export came from; the others are written, so the current stage is the same. When the current stage itself was the deleted one, the warning says where the pathway will stand instead (the stage before, or not started). A transition is taken as going to a deleted stage when it says `stage_deleted: true`, or when the file is an export (`format: "hero-app.export"`, also of version 1, which did not mark them) and its stage matches no stage of the pathway. In a file written for the import (`hero-app.pathway`), a stage that matches nothing stays an error: there it is a typo, not a deletion.

### `plans`

What the user follows at a time, with their goals ([ADR-0011](adr/0011-plans.md)). An indicator, a program or a pathway names its plan in its `plan` key: a plan of this file or of the account (an unknown name is an error).

| Key        | Required | Values                                                                         |
| ---------- | -------- | ------------------------------------------------------------------------------ |
| `name`     | yes      | 1 to 60 characters, unique among the user's plans                              |
| `note`     | no       | up to 4000 characters                                                          |
| `active`   | no       | `true`: the plan followed. Applied only to an account that follows no plan yet |
| `archived` | no       | `true`: a new plan is created archived; an existing one is never changed       |
| `goals`    | no       | its goals, below; a title is unique in the plan                                |

A **goal**:

| Key           | Required | Values                                                                                          |
| ------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `title`       | yes      | 1 to 120 characters                                                                             |
| `horizon`     | yes      | `short`, `medium` or `long` term                                                                |
| `note`        | no       | up to 4000 characters                                                                           |
| `target_date` | no       | a day; displayed, never read to decide                                                          |
| `achieved_at` | no       | when the user said it is reached (ISO 8601, written by the export); the app never sets it alone |
| `created_at`  | no       | when the goal was written (ISO 8601, written by the export); a window without days starts there |
| `target`      | no       | how the app follows it, below; missing: the user confirms it themselves                         |

A **target** has a `kind`:

| `kind`        | Keys                                                                                                                                                                                  | Meaning                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `manual`      | none                                                                                                                                                                                  | the user says it is reached                                                                         |
| `indicator`   | `indicator` (a name, not a `choice` indicator), `aggregate`, `comparator`, `threshold`, `window_days` and `min_entries` (1 to 365), `count_min` (required with `matching_days`)       | as a pathway criterion, over the last `window_days` days                                            |
| `sessions`    | `measure` (`sessions`, `active_days` with `count_min`; `adherence` with `threshold` 1 to 100), `window_days` (1 to 365, optional), `day` (`{ "program": "…", "day": "…" }`, optional) | done sessions of that day, or of the plan's days; without `window_days`, since the goal was written |
| `stage`       | `pathway`, `stage` (names)                                                                                                                                                            | reached once the pathway is at that stage or a later one, or finished                               |
| `performance` | reserved                                                                                                                                                                              | kept as written, not followed by the app yet                                                        |

### `places`

Where the user trains and what they have there ([ADR-0013](adr/0013-equipment-places.md)). At the start of a session, the app picks for each slot its movement, else its first alternative, that the place's equipment allows.

| Key                | Required | Values                                                                                                  |
| ------------------ | -------- | ------------------------------------------------------------------------------------------------------- |
| `name`             | yes      | 1 to 40 characters, unique among the user's places                                                      |
| `equipment`        | no       | keys of the library's equipment (`barbell`, `dumbbell`, `bands`, `cable`, `machine`, `kettlebells`…); missing: the body only |
| `band_levels`      | no       | 1 to 20: how many levels of elastic bands                                                               |
| `dumbbell_min_kg`  | no       | > 0, up to 200: the lightest dumbbell                                                                   |
| `dumbbell_step_kg` | no       | > 0, up to 50: the step between two dumbbells                                                           |

**A variant's own dose.** An alternative of a slot may add `label` (60 characters), `sets` (1 to 20), `rep_min` and `rep_max` (seconds for a timed movement; `rep_max` not under `rep_min`), `hold_seconds` (1 to 3600) and `load_kg` (0 to 1000; the band level for an elastic movement). A key left out takes the slot's value when the alternative is done.

**Before importing a program**, the screen compares each slot's equipment with the account's places and the file's: for each place, the exercises it cannot do, with the program's alternatives that place allows, else up to three library movements on the same muscle. They are suggestions to look at in the program: nothing is replaced.

## Idempotence: importing a file again

Importing the same file twice creates nothing the second time ("Rien à importer : tout est déjà dans ton compte"). By name:

- **Indicator** that exists: left as it is, except its `help`: an indicator without help gets the file's; a help already written is never replaced, and a warning says so when it differs from the file's. A different `type` is an error that stops the import (a type never changes).
- **Movement** that exists (own or library): reused, left as it is.
- **Program** that exists: reused, archived or not; the import never archives, unarchives or makes it active. Its **days** that exist are left as they are, except their **cadence** and their **mode**, set to the file's when the file gives them. A day of the file missing from the program is created with its slots. A day that exists but has no exercise (an import cut short) gets the file's slots. A day with as many exercises as the file is compared with it: configured as the file says, nothing is said; holding the file's movements still as `save_program_day` left them (3 default sets, no setting, superset or reason: an import cut before `save_slot`), its slots get the file's settings, supersets, sets and reasons; otherwise, as for a day with another number of exercises, it keeps them and a warning says so.
- **Pathway** that exists: same id and position. Its name, note and baseline become the file's. **Stages are matched by name**: a matched stage keeps its id and takes the file's length, note, days, groups and criteria. **Criteria are replaced** by the file's; a criterion identical to a saved one keeps its id, so a confirmed manual criterion stays confirmed as long as its words do not change. Stages saved but missing from the file are **kept**, after the file's (a warning lists them): the import never deletes a stage. **Transitions are never changed.** **Reminders** are matched by `after_days` and `label` (any case): one the pathway lacks is added, one it has is left as it is (its note and whether it is done are the account's). Its archive and its confirmed manual criteria are the account's: when the file archives it or confirms a criterion it already has and the account does not (the user's change, or an import cut right after `save_pathway`), they are kept and a warning says so; a manual criterion the import adds to it gets the file's confirmation.
- **Place** that exists, by name: left as it is (its equipment is the account's). A session of the file goes to the place of its `place` name.
- **Alternative** that a day already has: its dose is compared with the file's as its reason is; a day configured as the file says is left as it is.
- **Plan** that exists, by name: reused as it is (note, archive). A **goal** that its plan has, by title: left as it is. An indicator, a program or a pathway already in another plan stays there (a warning says so); one in no plan, or created by the import, goes to the file's plan. `active` only makes a plan followed in an account that follows none.
- **Journal values**, by indicator and day, with the rule of the CSV import: a value already noted the same way is skipped; one noted differently is kept ("Garder ce qui est déjà noté", the default) or replaced ("Remplacer"), the choice being offered only when there is such a value. Never a deletion.
- **Settings of a library movement** that the account already has: kept (a warning names them when they differ).
- **Session** that exists, by its exact time (`date_time`), or, in a file without it, by its local day, label and program day: left as it is. A session that has fewer exercises than the file, and those it has are the file's first ones (a run cut short), gets the others. Limit of a file without `date_time` (version 1): the local day is read in the phone's time zone, at import time. Imported from a phone in another time zone than the one the file was exported in, a session near midnight falls on another day, is not matched and is created a second time; a version 2 file, matched by its exact time, does not have this limit.

The import is **not atomic**: steps are written one after the other (indicators, movements, settings of library movements, programs, days, exercises, pathways, history, journal values in batches of 500, sessions 10 at a time). If one fails, the steps before it stay written and the screen says where it stopped; importing the same file again plans only what is missing. The screen shows the step being written ("12 sur 45 · Séances 101 à 110 sur 300").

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

## What the export adds

### `journal`

One item per day with at least a value, oldest first: `{ "date": day, "values": { "Indicateur A": 7, "Indicateur C": true, "Indicateur D": "Choix 1" } }`. A value is a number (note, number), `true` / `false` (yes / no), the text of a choice, or a list of texts for a multiple choice (`["Choix 1", "Choix 3"]`). Each name must be an indicator of the file or of the account (an error otherwise). Each value is checked as one typed in the app (bounds, a whole note, a known choice, a day not to come); a value that does not fit is **refused**, listed with its day and reason under the plan, and the rest is imported. A weekly indicator's value goes on the Monday of its week.

### `movement_settings`

The user's settings of **library** movements: `movement` (a library name or alias), and `unilateral`, `increment_kg` (> 0, up to 50), `load_type`, each optional. A setting is written only when the account has none for that movement; a movement the library no longer has is left out, with a warning.

### `sessions`

Oldest first.

| Key                      | Required | Values                                                                                                                                                          |
| ------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `date`                   | yes      | the local day of the session                                                                                                                                    |
| `date_time`              | no       | its exact time (ISO 8601, UTC). What a session is matched by; missing, the session is placed at noon of `date` and matched by its day                           |
| `started_at`, `ended_at` | no       | the start and end of a guided session                                                                                                                           |
| `label`                  | no       | the session's name                                                                                                                                              |
| `program`, `program_day` | no       | together: the program day. Linked to the account's day of the same names; without one, the session keeps its label and is linked to none                        |
| `body_weight_kg`         | no       | ≥ 0; missing: 0                                                                                                                                                 |
| `place`                  | no       | the name of the place it was done at, a place of the file or of the account; unknown: the session keeps no place                                               |
| `comment`                | no       | free text                                                                                                                                                       |
| `done`                   | no       | `true`: a session finished                                                                                                                                      |
| `exercises`              | no       | in the order they were logged: `movement` (a name, resolved as for a slot; unknown is an error), `comment` (200 characters), `effort` (0 to 10), `feel`, `sets`; the export adds `variant_of`, the slot's movement it was done as a variant of, for whoever reads the file (not imported) |

A **set**: `type` (`warmup`, `working` by default, `drop`, `cheat`, `switch`, `mini`), `side` (`left` / `right`), `load_kg` (required, ≥ 0), `reps` (missing: 0, for a timed set), `duration_seconds`, `completed_at`, `hold_seconds` (the tenue of each rep), `distance_m`, `effort` (0 to 10), and `target` (`load_kg`, `rep_min`, `rep_max`, `reason`: `increase`, `repeat`, `derived` or `calibration`): what the app proposed, with `rep_max` not under `rep_min`. An exercise's `feel` is its ressenti: `level` (`ok`, `discomfort` or `pain`), `pain` (0 to 10), `note` (500 characters), `recovered` and `worse_next_day` (`true` / `false`, the answers a slot's tolerance asks); other keys are kept as they are. An exercise without a set is left out (a warning counts them).

Exercises are written with `save_exercise`, as when they are logged, with an id chosen by the app. **Trophies** are never in the file: the database computes them from the sets written, so an imported history earns the same trophies (on the day of the import).

## The export reads back

The complete JSON export (Réglages → Exporter mes données) writes `format: "hero-app.export"`, `version: 4`: `places`, `plans` with their goals, `indicators`, `journal`, `movements` (the user's own), `movement_settings`, `programs`, `pathways` (with their `history` and `reminders`) and `sessions` with the keys above. Imported into an empty account, it gives the same plans (the active one followed) and goals, indicators, journal, movements and their settings, programs, pathways, history and sessions with their sets, and the trophies follow; imported again, or into the account it came from, it plans nothing.

What it does not bring back, on purpose:

- the transitions to a stage deleted since (above);
- the **active program**: the import never changes it; at the end it offers "Rendre actif" for each program it created;
- the slot an exercise was logged from: the session keeps its program day, and the guided session only reads a slot within the session it runs;
- the reminders, the timer and "Plus tard" of a proposal: settings kept on the device, never in the export;
- the name and email of the account: they belong to the account, not to its data.

## Versions

- **4** (current export): adds `places`, a variant's own dose on an alternative and the `place` of a session ([ADR-0013](adr/0013-equipment-places.md)).
- **3**: adds `plans` with their `goals`, and `plan` on an indicator, a program and a pathway ([ADR-0011](adr/0011-plans.md)).
- **2**: adds `date_time`, `started_at`, `ended_at` to a session, `completed_at` to a set, `movement_settings`, and `stage_deleted` to a transition. Read by this app only; an app that reads version 1 only refuses the file rather than leave parts out silently.
- **1**: the first export, and files written by hand. Still read: its sessions are matched by their day, label and program day, its transitions to a stage the pathway no longer has are left out, and what it lacks is not restored.

## Journal CSV

**Importer un journal** reads a CSV such as the app's own journal export:

- One header line, then one line per day. Empty lines are skipped.
- Separator: `;`, `,` or a tab, found on the header line. A UTF-8 byte order mark is accepted. Quotes as in RFC 4180 (`"a; b"`, `""` for a quote), CRLF or LF.
- The **date column** is the one named `date` (any case), or else the first column whose every value is a day. Days are `AAAA-MM-JJ` or `JJ/MM/AAAA`.
- Values: decimal comma or point (`7,5`), spaces inside numbers ignored; yes / no as `oui` / `non` (also `yes` / `no`, `true` / `false`, `vrai` / `faux`, and `1` / `0` for an indicator already yes / no); a choice by its text, any case; the choices of a multiple choice in one cell, separated by ` ; ` (as the app's CSV export writes them).

For each other column the screen proposes, and the user can change:

- the **indicator of the same name** (any case), when there is one;
- otherwise **"Créer un indicateur"** with a guessed type: only yes / no words give yes / no; whole numbers from 0 to 10 a note from 0 to 10; other numbers a number; 2 to 12 different texts a choice. Values only on Mondays (four at least) suggest a weekly indicator. Name, type and frequency can be changed before importing;
- otherwise **"Ignorer"** (an empty column, or a free text with more than 12 different values).

Every value is checked against its indicator before anything is written (bounds, whole note, known choice, a day not in the future); refused values are listed with their line, column and reason and are not written. A weekly indicator's value goes on the Monday of its week; two different values for the same week are refused. An empty cell never clears a value. A value already noted the same way is skipped; one noted differently is kept ("Garder ce qui est déjà noté", the default) or replaced ("Remplacer").

Values are written in batches of 500, each an upsert on (indicator, day). Importing the same CSV again writes nothing; the app's own CSV export imported back changes nothing.
