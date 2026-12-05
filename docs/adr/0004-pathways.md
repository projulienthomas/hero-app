---
status: accepted
---

# A pathway is an ordered series of stages with typed criteria, evaluated in the app, and its current stage is read from a dated history of transitions

Some users follow a plan made of stages over weeks or months: a first stage with a few program days, then the next one once some conditions hold, sometimes a step back when something goes wrong. Today they keep the stages, the conditions and the dates on paper and work out from the journal and their sessions whether they can move on. The app already has what those conditions read (indicators and their entries, sessions and the cadence of program days); it lacks the stages, the rules between them and where the user stands.

The app is generic: it cannot ship anyone's plan, and it must not judge the user's health. We decide that a user writes (or later imports) their own **pathway** of **stages**, each with **criteria** the app evaluates exactly as written and shows with their text; the app **proposes** a **transition**, the user confirms it, and only the confirmed transition is stored. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

## Shape

- **Pathways** (`pathways`). Owned by a user, with a name (unique per user, case-insensitive), a note, an optional **baseline** period (`baseline_from`, `baseline_to`, both or neither), a `position` and `archived_at`. A user can follow several pathways at once: the first one by position, not archived, is the main one; the others are shown as parallel tracks.
- **Stages** (`pathway_stages`). Ordered by `position`, with a name unique in the pathway, a note and an indicative length (`expected_days`) that is only displayed and never decides anything. `pathway_stage_days` links a stage to the program days to do while it is current.
- **Program days follow the current stages.** A program day linked to at least one stage is expected (listed under "Aujourd'hui", counted in adherence) only while one of those stages is current, from the day it was entered; a day linked to no stage is always expected. The **cadence** stays on the program day ([ADR-0001](0001-programs-as-data.md)): a stage that needs another frequency links another program day.
- **Criteria** (`pathway_criteria`). One typed rule per row, with a `role`:
  - `advance`: a condition to move on to the next stage;
  - `watch`: the same mechanics, read the other way: when it holds, the app raises an alert or proposes to step back (`watch_action` `alert` or `retreat`). A watch rule with no stage applies to every stage of the pathway.
  - Its `kind` decides which columns it uses, kept coherent by the check constraint `pathway_criteria_shape`:
    - `indicator`: an indicator (not a choice), an aggregate over a window of days (`average`, `sum`, `min`, `max`, or `matching_days`: the days whose value satisfies the threshold, with `count_min` and / or `count_max`), a comparator `lte` / `gte`, a threshold, a `reference` (`value`, or `baseline`: the average compared to the average of the baseline period, the threshold being a difference) and `min_entries`, the number of values needed before anything is concluded. A weekly indicator is read over whole weeks.
    - `sessions`: done sessions (`sessions`), days with a done session (`active_days`) or adherence in percent (`adherence`), of one program day or of the stage's days, over a window or since the stage began.
    - `min_days`: at least n days in the stage.
    - `manual`: a sentence the user confirms themselves (`confirmed_on`); never checked by the app. Changing its text clears the confirmation.
  - A criterion's `label` is the user's own words: for a watch rule, the message shown when it holds.
- **"k of n": criterion groups** (`pathway_criterion_groups`). A group belongs to a stage, with an optional label and `min_met` (1 to 50). An `advance` criterion can belong to a group (`group_id`); a watch rule cannot. **A stage can be passed when every advance criterion outside a group is met (or confirmed) and every group has at least `min_met` of its criteria met.** `save_pathway` refuses a group with fewer criteria than `min_met`. A group counts as one criterion in "x critères sur y". Groups do not nest: one level covers "at least three of these six indicators" without turning the rules into a tree.
- **Transitions** (`pathway_transitions`). The dated history of the pathway: `kind` `start`, `advance`, `retreat`, `jump` (to any stage), `finish` (no stage); `from_stage_id`, `to_stage_id`, the stage's name kept at the time, `effective_on` (the user's local day), whether the app had proposed it, and the reasons shown then. **The current stage is the `to_stage_id` of the last transition by `effective_on`, then `created_at`**; there is no `current_stage_id` column. A trigger refuses a transition dated before the previous one or more than a day ahead of the UTC day, and keeps each row inside its pathway. Undoing the last transition deletes it.
- **Windows start again on entering a stage.** A criterion over 14 days reads the last 14 days, never before the day the stage was entered: a stage entered again after a step back starts from zero.
- **Writes.** `save_pathway(p_id, p_pathway)` writes a pathway, its stages, their days, groups and criteria in one transaction, from a document whose every row carries the id the app generated: sending it twice changes nothing. It deletes the rows the document no longer has, refuses to delete the current stage (change stage first) and refuses a group that cannot be met. A transition, its undo and the confirmation of a manual criterion are plain writes on one table. RLS on every table: the owner only, checked through the pathway.
- **Evaluation in the app.** `apps/mobile/lib/pathway/` reads the rows, the journal and the sessions and returns, for each criterion, a status (`met`, `not_met`, `insufficient_data` when fewer than `min_entries` values exist, `to_confirm`, `confirmed`, and for watch rules `triggered` or `note`), its value, its target and a sentence in French ("11 jours sur 14 à 6 ou plus", "6 valeurs sur 10 nécessaires"). A day without a value is absent, never a zero. Pure, unit-tested in three time zones.
- **Proposals.** Computed on each screen, never stored. Stepping back comes first, then an alert, then moving on; nothing moves on while a watch rule holds. When everything measurable is met and only manual criteria are left, the app asks to confirm them. "Plus tard" silences a stage's alert or step back for 7 days, on the device only.
- **Wording.** The app shows the rules as the user wrote them and adds nothing of its own: no advice, no judgment, no red for a missed day or a stage longer than its indicative length. Every stage screen carries the same fixed notice: "Ces règles sont celles que tu as saisies ou importées. L'application les applique telles quelles et ne donne aucun avis médical."

## Considered options

- **One JSON document per pathway** (stages and rules in a `jsonb` column). Nothing to migrate when a rule gains a parameter, and an import would be a copy. But no constraint on a rule, no foreign key to the indicator or program day it reads (deleting one would leave rules pointing nowhere), and every reader has to guess the shape. Typed columns with a check constraint per kind cover the rules users write; a new kind is one enum value and one constraint branch.
- **A `current_stage_id` column on the pathway.** One read instead of a sort, but two sources for the same fact that can disagree (a transition undone, a write lost halfway). The history is short; reading its last row is cheap.
- **Evaluating the criteria in SQL** (a view or an RPC). One place for the truth, but the windows, the local day of a session, the adherence of a cadence and the sentences shown are already pure TypeScript for the home screen; doing it twice would let them drift, and the app has to explain each result in words anyway.
- **The cadence on the stage–program day link.** No duplicated program day when only the frequency changes from one stage to the next, but users without a pathway would have no cadence, and the home screen would need two sources for it.
- **Only "all criteria".** Simpler, but a common way to write a stage is "at least k of these n". A group column added later would have meant migrating rules already written.
- **A free boolean expression** (and / or trees). Covers everything, but is hard to edit on a phone and hard to read back in one sentence; one level of groups is enough for now.
- **Moving on automatically.** Rejected: the app proposes, the user decides, and a manual criterion is never checked for them.

## Consequences

- Deleting an indicator deletes the criteria that read it (cascade); its confirmation message says so. Deleting a program day removes it from the stages and deletes the session criteria that name it.
- A stage deleted outside `save_pathway` (a direct write through the API) is not protected against being the current one: its transitions lose their stage (`set null`) and keep its name. The app always goes through the RPC.
- The day of a session is read in the device's time zone, as on the home screen: after a trip, an old session can move to another day and change a criterion's count.
- Pathways need the server, like the journal ([ADR-0003](0003-journal-indicators.md)); they are not part of what the guided session keeps on the device.
- Pathways are not in the export yet, and there is no import: both come with the import step, from neutral files.
- The app ships no pathway, stage or rule: everything is the user's own data, entered or imported by them.
