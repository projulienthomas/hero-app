---
status: accepted
---

# Indicator periods and session days are conditions of the journal; pathway reminders are their own rows

The daily journal asked too many indicators every day: some only matter during an observation of a few days, others only on the days the user trains. A pathway had no dated checkpoint either (« semaine 6 : faire le point »). Terms follow [GLOSSARY.md](../../GLOSSARY.md); this extends [ADR-0003](0003-journal-indicators.md), [ADR-0004](0004-pathways.md) and [ADR-0012](0012-advanced-rules.md).

## Decision

- **Indicator period**: `indicators.ask_from` / `ask_until`, local days, each optional, checked by `indicators_ask_window`. Outside the period an indicator is neither shown nor missing, as a conditional indicator on the other days; its values stay in the history, and a value already noted on a day keeps it shown that day. A period applies to every cadence (a check outside its period is not offered) and combines with a condition: both must hold.
- **Session days**: `indicators.ask_on_session_day`, a third condition next to `ask_after_program_day_id` and `ask_if_indicator_id`, one at most (`indicators_one_condition`). Any session on the day counts, done or in progress, unlike `ask_after_program_day_id` which waits for a done session of its day: what is noted during or right after a session must be asked while it runs.
- Both are decided by `isAsked` in `lib/journal/indicators.ts`, so the journal's counters (« 2 sur 26 renseignés »), the home screen, the day-by-day view, streaks and local reminders follow without change.
- **Pathway reminders**: a table `pathway_reminders` (`after_days` from the pathway's start, `label`, `note`, `done_on` the user's local day). The start is the first transition, as the pathway screen's « Jour n ». A reminder is due from its day on until done; the pathway screen lists them all, « Mon parcours » on the home screen shows the due ones with « Fait ». Never read to decide anything, never a notification.

## Considered options

- **Reminders in `save_pathway`'s document**: rejected. Marking one done is a plain write of one row, like confirming a manual criterion; carrying reminders in the document would rewrite the whole pathway for it and tie them to the stage editor. They are plain writes under row level security.
- **Reminders as a jsonb column on `pathways`**: rejected. Marking one done would rewrite the others, and the database could not check their shape row by row.
- **Reminders as local notifications** ([ADR-0005](0005-local-reminders.md)): not now. A checkpoint stays on screen until done; a notification is missed once dismissed.
- **A period per week for a weekly indicator** (its Monday compared): rejected. The day shown is compared, the simplest rule to explain; a weekly value noted keeps it shown.

## Consequences

- An older build ignores the new columns: it asks the indicator every day and shows no reminder. Older import files import unchanged; the export writes `ask_on_session_day`, `ask_from`, `ask_until` and a pathway's `reminders` only when they are set.
- An import adds the reminders a pathway lacks, matched by `after_days` and `label`; one already there keeps its note and whether it is done.
