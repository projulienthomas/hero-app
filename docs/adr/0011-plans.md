---
status: accepted
---

# A plan gathers what a user follows, with goals at three terms

Programs ([ADR-0001](0001-programs-as-data.md)), the journal ([ADR-0003](0003-journal-indicators.md)) and pathways ([ADR-0004](0004-pathways.md)) are three objects side by side: nothing says which of them belong together, so every screen shows everything, and a user following two things at once (a rehabilitation and a strength program) sees them mixed. Nothing holds what they aim at either, short, medium or long term. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide to add one object above them, the **plan**, with its **goals**. The tables already there do not change shape: each gets a nullable `plan_id`. Everything a plan computes (what it shows, where a goal stands) is TypeScript, as the criteria of a pathway.

## Shape

- **`plans`**: `owner_id`, `name` (1 to 60 characters, unique per user, case ignored: what an import matches on), `note`, `position`, `archived_at`, `dashboard_config` (a JSON object read by the app only: the home screen's layout for this plan), `created_at`, `updated_at`. Row level security as every table: a user only sees and writes their own.
- **`profiles.active_plan_id`**: the plan the app shows. As the active program ([ADR-0006](0006-program-archive.md)), the trigger `check_active_plan` keeps it one of the user's own plans not archived, and `move_active_plan` moves it to the next plan not archived (`position`, `created_at`) when it is archived, or to null.
- **`programs.plan_id`, `pathways.plan_id`, `indicators.plan_id`** (nullable, `on delete set null`). An item **in no plan** (`null`) shows with every plan: what existed before plans, and what a user keeps apart on purpose (body weight, steps). The trigger `check_plan_link` refuses a plan of another user. The main pathway and the tracks of a plan are its pathways not archived in their `position` order: the first is the main one, as today.
- **`goals`**: `plan_id` (`on delete cascade`), `horizon` (`short`, `medium`, `long`), `title` (unique in its plan, case ignored), `note`, `target_date` (a local day, displayed, never read to decide), `target_kind`, `target_config`, `achieved_at`, `position`.
- **A goal's target.** `manual`: nothing to evaluate, the user says it is reached. `indicator` and `sessions`: the keys of a pathway criterion of the same kind (`indicator_id`, `aggregate`, `comparator`, `threshold`, `window_days`, `min_entries`, `count_min`; `session_measure`, `count_min` or `threshold`, `window_days`, `program_day_id`), evaluated by the same engine (`lib/pathway/criteria.ts`) on a window ending today; without `window_days`, since the goal was written; without a day, the sessions of the plan's days. `stage`: `pathway_id` and `stage_id`, reached once the pathway's current stage is that one or a later one, or the pathway is finished. `performance` is reserved for the criteria on logged sets: it is accepted and kept, never evaluated yet. A check constraint (`goals_target_shape`) asks for the keys of each kind; the app checks their values (`lib/goals/target.ts`).
- **Reached is the user's word.** `achieved_at` is only ever set by the user ("C’est atteint"). The app shows that a goal's rule holds ("règle remplie") and its progress from 0 to 1; it never marks a goal reached, as it never confirms a manual criterion (principle 7).
- **Backfill.** Each user with a program, a pathway or an indicator not archived and no plan gets one plan, « Mon plan », holding them, and made active. Run again, it creates nothing.
- **Account deletion** needs no change: plans and goals cascade from the profile ([ADR-0009](0009-account-deletion.md)).

## In the app

- `lib/plan/resolve.ts` assembles the active plan: the profile's when it is a current plan, else the first current one; its programs, main pathway and tracks, indicators (its own and those in no plan), and goals. A user without any plan gets one made up on the spot, holding everything they have, so nothing changes for an account the backfill did not reach.
- `lib/goals/evaluate.ts` gives each goal its state (`achieved`, `met`, `in_progress`, `insufficient_data`, `to_confirm`, `not_followed`), its progress and one sentence, and `goalsByHorizon` the three groups of the macro view.
- **Plan et objectifs** (from the Mon plan tab) shows the plan followed and its goals short, medium then long term, picks the plan followed, and edits plans (name, note, what they hold, archive) and goals. The **Mon plan** tab reads `usePlanGoals` for its « Vue globale » (the plan, its main pathway as a frieze, its tracks, its goals, its watch rules) and its « Séances » (the program days of the current stages, `lib/plan/plan-tab.ts`).
- **Export and import** (format version 3, [IMPORT.md](../IMPORT.md)): `plans` with their `goals`, and a `plan` (by name) on an indicator, a program or a pathway. A plan, a goal (by title in its plan) or a link that exists is left as it is; `active` is applied only to an account that follows no plan. Files of versions 1 and 2 still read.

## Considered options

- **A plan computed in the app only** (no table). Nothing to migrate, but the grouping would live on one device, could not be exported, and two devices would show different plans.
- **Join tables** (`plan_programs`, `plan_pathways`, `plan_indicators`). An item could belong to several plans, but every read gets a join and every screen a choice to make; one nullable column, with "in no plan" meaning "in every plan", covers sharing an indicator between plans.
- **Goals as pathway criteria.** The engine is the same, but a goal is not a condition to leave a stage: it has its own term, title and date, and a plan without any pathway (a strength program) still has goals.
- **Goals marked reached by the app.** Simpler to read at a glance, but the app would decide for the user that a goal is behind them; it shows that the rule holds and leaves the word to them.

## Consequences

- The migration is additive; an older build ignores the new columns and tables.
- Programs, pathways and indicators are not filtered by plan yet outside the Plan screen: the home screen and the navigation will read the plan view.
- A goal pointing to a stage deleted since is kept and shown "Étape introuvable"; the export leaves its target out.
