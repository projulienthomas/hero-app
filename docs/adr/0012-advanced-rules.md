---
status: accepted
---

# Advanced rules stay typed columns, evaluated in the app, and the app only repeats the user's words

Real programs write rules the first pathways could not hold: « 2 jours de suite au-dessus de ma médiane des 14 derniers jours, sans compter les jours marqués », « jusqu’à 2 jours de suite revenus à +1 », « A ou B », a question only asked after a given session, a multiple choice, and an effort tolerance per exercise (« douleur locale ≤ 3/10, revenue en 30 min, pas plus forte le lendemain ») that a performance must respect. Terms follow [GLOSSARY.md](../../GLOSSARY.md); this extends [ADR-0003](0003-journal-indicators.md) and [ADR-0004](0004-pathways.md).

We decide to add these as **typed, nullable columns** next to the existing ones, checked by the database's shapes and evaluated by the pure modules of the app, never by a rule language and never in SQL.

## Shape

- **Rolling reference**: `pathway_criteria.reference_days` (null: the pathway's fixed period, as before), `reference_stat` (mean, the default, or median) and `exclude_indicator_id` (a yes / no indicator whose « oui » days are left out). A mean reads the days before its window; days in a row read the days before each day.
- **Days in a row**: the aggregate `consecutive_days` with `count_min` days, and an optional end condition `end_comparator` / `end_threshold` / `end_count`. The state is computed by walking the window day by day: it starts the day the condition held `count_min` days in a row and ends the day the end condition held `end_count` days in a row, or without one the first day the condition no longer holds. A day without a value (or without a reference) breaks a run but never ends the state.
- **« A ou B »**: the existing group with `min_met = 1`. One level is enough; the AND between the criteria of a stage is unchanged.
- **Conditional indicators**: `indicators.ask_after_program_day_id` or `ask_if_indicator_id`, one at most. `isAsked` in `lib/journal/indicators.ts` decides for a day; the journal, the home screen, the day-by-day view and the reminders leave out an indicator not asked, so it is never missing.
- **Multiple choice**: `indicators.multiple` and `indicator_entries.value_choices` (value_text stays null); the trigger checks every choice.
- **Tolerance**: `slots.tolerance` (jsonb with four known keys, checked by `private.valid_tolerance`), written on the slot row like `progression_step`. The ressenti gains `recovered` and `worse_next_day`. `toleranceStatus` is within, exceeded or unknown (a limit not answered yet); a performance criterion with `perf_within_tolerance` only counts sessions within it. When exceeded, the app shows the consequence the user wrote, word for word, or « Tolérance dépassée. » without one.

## Considered options

- **A small rule language** (an expression per criterion): rejected. It would need its own parser, editor and error messages, and the database could no longer check a rule's shape; the import file would stop being readable by a person.
- **Storing the state of a watch rule** (triggered since, ended on): rejected, as for proposals. The state is recomputed from the journal each time; correcting a value corrects the state.
- **Nested OR / AND groups**: rejected for now. One level of « k of n » covers the rules seen; deeper trees would need another editor.
- **A tolerance on the movement**: rejected. The same movement can be done with different limits in two programs; the limits belong to the slot.

## Consequences

- An older build reads the new columns as absent: a rolling reference reads as the pathway's period, days in a row as an unknown aggregate it does not show. Older files import unchanged; the export writes the new keys only when they are set.
- « Copier pour Claude » shows the reference a rolling criterion read, the state of days in a row (« Depuis le 3 déc. · fin : 1 jour sur 2 »), and « A ou B » groups with each criterion's state.
- The routine express notes one ressenti for the whole routine: it is compared to the tolerance only when every slot with one shares the same.
