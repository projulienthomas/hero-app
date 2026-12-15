---
status: accepted
---

# Episodes read watch rules, and a rolling reference can be read further back and capped

A long pathway hits four limits of the rules of [ADR-0012](0012-advanced-rules.md). A criterion « no bad day in the last 14 days » can only count the days a yes / no indicator is « oui »: when a watch rule on a number triggers and the user did not tick the box, the stage still passes. A rolling reference follows a slow rise and hides it. A trend can only be compared to the days just before it. And how long a bad run lasts, or how often one starts, cannot be measured. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide to add an **episode** kind of criterion and two columns on the rolling reference, typed and nullable as in ADR-0012, evaluated in the app, never in SQL.

## Shape

- **Episode day**: a day on which one of the watch rules listed in `pathway_criteria.episode_rule_ids` is triggered, each evaluated as if that day were today, or on which the yes / no indicator `indicator_id` is « oui ». The listed rules are watch rules of the same pathway read from an indicator (never another episode, so nothing loops). A day is **known** when one of these indicators has a value on it; `min_entries` known days are needed before anything is concluded.
- **Kind `episode`**, with the aggregates `matching_days` (episode days against `count_min` / `count_max`, as for an indicator), `consecutive_days` (the current episode: episode days in a row up to the last known day, so a day not noted yet does not end it, against `count_min`) and the new `starts` (episodes that began in the window: an episode day after a day that was not one, against `count_min`). The same kind is a criterion or a watch rule (`alert` or `retreat`).
- **Reference offset**: `reference_offset_days` leaves that many days between the window and its rolling reference (« the last 7 days against days 15 to 28 before »).
- **Reference cap**: `reference_cap_plus`: the reference used is the lower of the rolling one and the mean of the pathway's fixed period plus this margin. Without a value over the fixed period, the rolling reference alone. A cap needs the pathway to have a period; both columns need `reference_days`.
- **Import**: an episode names its rules by their `label` (`"rules": ["Hausse A"]`), which must match exactly one watch rule of the pathway; the cap is `"reference_cap": { "baseline_plus": 1 }`. The format version does not change: older files read as before, and an older app refuses a file with these keys rather than drop them.
- `save_pathway` stores the rule ids, drops from a list a rule the document no longer has, and refuses an id that is not a watch rule of the pathway read from an indicator.

## Considered options

- **A stored episode state** (started on, ended on): rejected, as for ADR-0012. It is recomputed from the journal; correcting a value corrects every episode.
- **Episodes as a flag on each watch rule** (« counts as an episode »): rejected. Two criteria can need different sets of rules (a stage and the whole pathway), and the list belongs to the criterion that reads it.
- **A cap in either direction by comparator**: rejected for now. Worsening is read upward in the rules seen; a downward floor can be added as another column if a rule needs it.
- **Naming rules by position in the file**: rejected. A label is what the user reads on screen, and it survives the rules being reordered.

## Consequences

- An episode evaluates its rules once per day of its window: a 28-day window over three rules is about a hundred evaluations, still instant on the journal of a year.
- The in-app editor shows an episode's sentence and lets the user change its message and action; its rules and counts are written in an import file. Deleting the last rule an episode reads is refused by the editor's checks.
- A rule an episode reads needs a label unique among the pathway's watch rules for the export to read back; the export writes the labels as they are.
- « Copier pour Claude » shows the state of an episode watch rule, as for days in a row.
