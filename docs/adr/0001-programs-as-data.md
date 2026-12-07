---
status: accepted
---

# Programs, set schemes and progression rules are data, and movements are separate from prescriptions

The schema inherited from the Mongo app encodes one program: session types are a Postgres enum (`Upper A`, `Lower`, `Upper B`, `Séance A`, `Séance B`), an `exercise_types` row mixes the movement with how a program uses it (`rep_range_1..4`, `timer_seconds`, `advice`, `session_types`), and techniques live in free text (`Top set puis -10 % du poids à chaque série`). So the same movement exists twice when two program days prescribe it differently, history splits with it, a new program needs a migration, and the app cannot compute what to lift next. The default data also carries a coach's wording, which a public app cannot ship.

We decide to model programs as data, with the movement on one side and the prescription on the other, and to compute set targets in the app from typed progression rules. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

## Shape

- **Movements.** A shared, read-only library seeded from a public domain source (free-exercise-db: name, muscles, equipment, images), plus custom movements owned by a user. A movement has a load type, a default increment from its equipment, and whether it is unilateral. Per-user settings (increment at their gym, setup notes such as bench angle) sit beside it, not in it.
- **Programs.** `program templates` → `program days` (ordered) → `slots` (ordered, key lift flag, optional superset group) → `set prescriptions` (rep range, load relative to the previous set: same, minus a percentage, plus a step; rest after, rest per side). A slot also has its progression rule, its finisher, its choices (movement options, with an optional dependency on another slot's choice), its alternatives with their reason, a tempo and a coaching note. Everything the engine reads is a typed column; free text is only for notes.
- **A user's program is a copy** of a template, made when they start it, with their choices recorded. Editing it never touches the template, and template changes do not propagate.
- **Sessions** reference a program day (null for an ad hoc session) instead of the enum. A logged exercise references a movement and, when it came from the program, the slot. A logged set gains a kind (warm-up, working, drop, cheat, switch, mini-set), a side, and an order within its set.
- **Progression engine.** A pure TypeScript module in the mobile app takes a slot, its prescriptions and the movement's last performance, and returns the target of each set, the warm-up ramp, and whether the movement stagnates. Targets are computed on display, not stored. It is the first unit-tested code in the mobile app.
- **Trophies** stay in SQL, evaluated by triggers, but are keyed by movement instead of exercise type.
- **Seeds** contain only neutral data: the movement library and, at most, a starter template written for this app. No third-party program, text or technique name.

## Considered options

- **Keep the enum and add columns to `exercise_types`.** Cheapest now, but every new program or set scheme is a migration, and duplicated movements keep splitting history.
- **One JSON document per program.** Easy to edit as a whole, but no foreign keys to movements, and "every performance on this slot" or "every program using this movement" become document scans.
- **Progression engine in SQL**, like trophies. Authoritative, but targets are suggestions the lifter may ignore, they must be available offline in a gym, and the rules will change often: TypeScript is quicker to iterate on and to test. Trophies stay in SQL because they are awarded once and must not depend on the client.

## Consequences

- Existing accounts are migrated in place: each exercise type becomes a library movement (matched by name) or a custom movement; the programs of one account become one program with one program day per former session type; `rep_range_1..4` and `timer_seconds` become set prescriptions; `advice` becomes the slot note; sessions and logged exercises are repointed. The owner's current program, including the coach's wording, survives as that user's private data only.
- `scripts/sync-mongo-delta.js` writes into today's tables and runs once more before the Supabase build ships. The schema change lands after that final sync, or the script is updated in the same change.
- `save_exercise` and `save_program` are rewritten for the new tables; `apps/mobile/types/database.ts` is regenerated.

## Implementation (migration `20261015120000_programs_as_data`)

- **No templates yet.** A user owns `programs` directly; `program_templates` comes with the first shared template. New users get the default movement list and an empty program with one day.
- **Legacy schema.** The Mongo-era tables moved to `legacy`, unchanged, and keep receiving the sync. `private.migrate_legacy()` converts them with the same ids, idempotently, and refreshes a converted row only when its legacy source is newer. The 3-day and 2-day session types become two programs, one day per session type; `rep_range_*` become set prescriptions (top set and back-off sets recognised from the old advice text), `timer_seconds` the slot's rest, `advice` the movement's notes.
- **Choices and finishers** are not modelled yet beyond the slot's `finisher_*` columns: the guided session that uses them is the next step.
- **Progression engine**: `apps/mobile/lib/progression/engine.ts`, unit-tested with `npm test`. The logging screen prefills each set with its target.

## Note (2026-12-05): library image sources

The library was described above as "seeded from a public domain source". That was too strong: free-exercise-db is published under the Unlicense, but the repository does not document where its photos come from. Since migration `20261205160000_movement_image_sources`, each library movement records its image source (and author, when the license requires it), and the app credits it with the images and in a credits screen:

- 184 movements show CC0 illustrations from [open-exercise-illustrations](https://github.com/hitmanrepo/open-exercise-illustrations) instead of their photos, and 21 movements were added with theirs. The illustrations are AI-generated and were not reviewed by a coach or a medical professional.
- 552 movements keep their free-exercise-db photos, of uncertain origin.
- Two movements were added with drawings from Wikimedia Commons by BruceBlaus, under CC BY-SA 4.0: author and license are shown with the image.

The mapping lives in `scripts/movement-visuals.json`; the names, muscles and instructions still come from free-exercise-db.

## Note (2026-12-07): stagnation and deload

The docs said stagnation is "the same performance for a set number of sessions" on key lifts, answered by suggesting the slot's alternative ([FLOWS.md](../FLOWS.md), "Swap a movement"), and that coming back to the original movement restarts about 5 % lower. They did not say how many sessions, nor what the target becomes. Decided, as a conservative default:

- **Stagnation** (`stagnates` in `lib/progression/engine.ts`): the movement's last three performances, ordered by their session's date, were done at the same load on the first working set, and none beat the one before it (no more load and no more reps on any set). Missing the bottom of the rep range is not stagnation on its own (decided 2026-12-07, replacing a first rule that also counted three sessions all under the bottom of the range): a lifter adding a rep each session below the range (5, 6, 7 toward 8-12), or whose range was just raised, is progressing and keeps the same load. Any slot, not only key lifts, under the `per_set` or `all_sets` rule; never under `manual`, and never when the first set would go up anyway (reaching the top of the range three times is not a stall).
- **Deload**: each set that would repeat its load gets about 10 % less, rounded down to the movement's increment, at least one increment off and never below one increment; a back-off set that just earned an increase keeps it, a set without history is derived from the lighter one. Reason `deload`, shown as « Trois séances sans progresser : on allège pour repartir. » with a down arrow.
- **Where a lighter load makes no sense** (a movement without a load, a timed set, an assisted movement whose load is help, a load already at one increment) the target stays and its reason is `stalled`: « Trois séances sans progresser : même objectif, vise au moins le bas de la fourchette. »
- **After a deload** the next sessions are at another load, so they never count as stagnation at once; the normal progression resumes from what was lifted. A deload ignored (the old load lifted again) is proposed again.
- **Alternative**: on a key lift that stagnates, the guided session also names the slot's alternative whose reason is `stagnation`, while it can still be swapped.
- **Stored reason**: `logged_sets.target_reason` is checked against four values (a check constraint and `save_exercise`). Without a migration, `deload` is stored as `derived` (a load the app computed, not the last one) and `stalled` as `repeat` (`storedReason`); the target load kept beside it tells a deload apart.
- **Not wired**: `reentryWeight` (about 5 % lower when coming back to a movement after an alternative). The app does not know yet that a slot comes back from an alternative, and no doc defines a break length for a restart after a pause.
- **Known limit: the history is the movement's, not the slot's.** The three performances are read per movement, whatever slot or day they were done in: a movement done in two slots with different ranges or loads (heavy on one day, light on another) mixes both histories, so the loads differ and it rarely counts as stagnation, or a light day's performance becomes the base of the heavy day's target.
- **Order of performances**: the last performances are read by the date of their session, then by when they were recorded (`lib/progression/history.ts`, `PERFORMANCES_READ` = 3 in `lib/queries/exercises.ts`), so a session typed in late for an earlier day no longer becomes the base of the targets.

## Note (2026-12-06): archived programs

Since migration `20261208090000_program_archive`, a program can be archived (`programs.archived_at`): its days are no longer offered nor expected, its sessions and history stay. `profiles.active_program_id` must point at one of the user's own programs not archived, and archiving the active program moves it to the oldest program not archived. See [ADR-0006](0006-program-archive.md).
