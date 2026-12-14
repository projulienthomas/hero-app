# Product

Hero App is a strength training logbook that tells you what to lift today. You bring a program (written by you or by a coach), the app runs it session after session: it shows each set's target, logs what you actually did, and computes the next target from the program's progression rules.

Beside the logbook, a **journal** lets the user note a few **indicators** of their own every day or every week and follow them over time, and everything they entered can be exported. A **pathway** follows a plan in **stages** over weeks or months: the user writes the **criteria** to move from one stage to the next, the app evaluates them from the journal and the sessions and **proposes** the **transition**, the user confirms it.

Words in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). User flows are in [FLOWS.md](FLOWS.md), the data model decision in [ADR-0001](adr/0001-programs-as-data.md), the journal in [ADR-0003](adr/0003-journal-indicators.md), pathways in [ADR-0004](adr/0004-pathways.md).

## Who it is for

Someone who trains 2 to 4 times a week on a fixed **program** of compound and isolation lifts, and who progresses by beating last week's numbers. Today they carry the program in a PDF and the numbers in a paper notebook or a spreadsheet, and they do the math between sets: "last week 80 kg × 6 on the top set, so +2.5 kg; the back-off set is 10 % lighter; set 2 only made 7 reps, so it stays".

The app removes that bookkeeping. The lifter only lifts, types two numbers, and rests.

## Principles

1. **The logbook is the product.** Logging a set takes seconds and happens during the rest, one-handed: validating a set starts the rest timer.
2. **The app proposes, the lifter decides.** The **target** of each set is computed from the last **performance** and the **progression rule**. The lifter can always log something else; nothing is blocked.
3. **Programs are data.** Any program the user can write on paper can be entered without a code change: number of days, set schemes, rep ranges, rest, supersets, finishers, choices and alternatives.
4. **Progress is per movement.** History, records and trophies follow the **movement** (incline bench press), not the program slot it was done in.
5. **Generic, no third-party content.** The app ships a neutral movement library. Coaches' programs, texts and technique names are never bundled; a user's program is private data on their account. An official template only comes from an agreement with its author, imported as data. The journal follows the same rule: indicators are defined by each user, and the app only offers a few neutral models (pain, sleep, stress, energy), never a protocol or medical content. Pathways too: the app ships no pathway, stage or rule; each one is written or imported by its user.
6. **Native and calm.** iOS-first, native controls (Expo UI) and HeroUI Native components, dark mode, no clutter mid-session.
7. **Rules are the user's, applied as written.** For a pathway, the app applies the rules the user entered or imported, shows their text, and says nothing of its own: no advice, no judgment. It proposes, the user confirms; a manual criterion is never checked for them. Nothing is shown in red for a missed day, and an indicative length is never presented as a deadline. Every stage screen carries the same fixed notice: "Ces règles sont celles que tu as saisies ou importées. L'application les applique telles quelles et ne donne aucun avis médical."

## What exists today

- Email, Apple and Google sign-in (Supabase Auth).
- Sessions of a given type (`Upper A`, `Lower`, `Upper B`, `Séance A`, `Séance B`), with body weight, comment and done state.
- Exercise logging with up to 4 sets, prefilled with the last performance of the same exercise, and a rest timer.
- A program per session type, with ordered exercises and alternatives, and a "next exercise" suggestion during a session.
- Per-user exercise types (copied from defaults at sign-up), stats, trophies relative to body weight (evaluated in SQL), feedback form.

Its limits are the reason for [ADR-0001](adr/0001-programs-as-data.md): session types are a hard-coded enum, set schemes and techniques are free text, the same movement is duplicated per program, and the default data contains a coach's wording.

## Scope

### v1: run any program

- Programs as data: **program template**, **program days**, **slots**, **set prescriptions**, **set schemes** and **progression rules**.
- A user picks or writes a program, makes its **choices** (squat or leg press), and sees today's **session** with a **target** for every set.
- Each set shows its target; validating it starts the rest timer.
- Supersets, drop sets, cheat-then-switch finishers and rest-pause mini-sets are guided.
- **Alternatives** with a reason (equipment, preference, pain, stagnation); **stagnation** is detected and an alternative suggested.
- **Warm-up ramp** generated from the working weight; warm-up sets do not count in stats.
- Neutral movement library with images, each credited in the app: photos from free-exercise-db (origin undocumented), CC0 AI-generated illustrations not reviewed by a professional (open-exercise-illustrations), and two CC BY-SA 4.0 drawings from Wikimedia Commons.
- Migration of existing accounts without losing history.
- Several programs side by side: the **active program** gives the next day; the days with a **cadence** of every program are expected. A program no longer followed is **archived**: it leaves the new session sheet, "Aujourd'hui", the reminders and adherence, and keeps its history ([ADR-0006](adr/0006-program-archive.md)).

### Journal and export

- A **journal** of **indicators** the user defines: a bounded note, a number with a unit, yes / no, or a choice among a list, noted every day or every week, grouped and ordered as they wish. An indicator can be archived (history kept) or deleted.
- Fast entry day by day, saved as each value is entered; weekly indicators are noted once for the week.
- Charts per indicator over 6 weeks, 3 months or everything: the daily values, the average of the last 7 days against the 7 before with a trend colored by the indicator's direction, yes days per week, and how often each choice was picked. A day without a value is never a zero.
- « Copier pour Claude »: a short summary of the last 7, 14 or 28 days in the clipboard, written for an assistant: stage and criteria with their value, watch rules that hold, the journal day by day, the sessions with their sets. Only the user's own values and rules, no advice.
- Export of the user's own data as files: a complete, self-describing JSON (indicators, journal, movements, programs, pathways, sessions and their sets) that can be handed as is to a person or a language model and read back by the import, and the journal as a CSV for a spreadsheet.
- Import of a journal history from a CSV (the app's own, or a spreadsheet's): each column matched to an indicator, created or ignored, every value checked before it is written.
- The journal needs a connection in this step; it is not part of what the guided session keeps on the device.

### Pathways

- A **pathway** of ordered **stages** written by the user, each with an indicative length, a note, the program days to do while it is current, and **criteria**: an indicator over a window of days (average, sum, minimum, maximum, or number of days at a threshold, against a value or a **baseline** period), sessions or **adherence**, a minimum number of days, or a sentence the user confirms. "At least k of n" through **criterion groups**. **Watch rules** raise an alert or propose to step back, with the user's own message.
- Several pathways at once: the first is the main one, the others are parallel tracks.
- A global view (every stage on a timeline, the day of the pathway, the current stage and its criteria met) and a stage view (each criterion with its value and a sentence, the groups, the watch rules, the history). The home screen shows the current stage of each pathway and the app's proposal; the day-by-day view shows the stage of each day and marks the days a stage changed.
- Program days linked to stages are only expected while one of those stages is current.
- The app proposes a **transition** (move on, step back, an alert); the user confirms it with a date and a note, or chooses "Plus tard". The last transition can be undone; a stage can be changed by hand at any time.
- Pathways need a connection, like the journal. They are in the complete export, and a pathway written by the user (with its indicators, movements, programs and history) can be imported from a JSON file ([IMPORT.md](IMPORT.md)); importing the same file again creates nothing. At the end, the app offers to make a new program active and to start a new pathway; it never does either on its own.

### Plans and navigation

- A **plan** gathers what the user follows at a time: programs, pathways, indicators and **goals** short, medium and long term ([ADR-0011](adr/0011-plans.md)).
- Four tabs, by intent: Aujourd’hui (what to do now), Mon plan (the plan from above: long-term goal, frieze of the main pathway's stages, tracks, goals, watch rules; and day by day: the program days of the current stage with their cadence, their mode and each exercise's dose and Consignes), Journal, and Progrès (the synthesis and the history of the sessions). Réglages, a rare destination, opens from Aujourd’hui.

### Motivation

- **Regularity** against what the plan expects, not against a session every day: a day is complete when its routines and its journal are done, a week when its sessions done n times a week are; the complete days or weeks in a row, and the active days of the last 30. While a watch rule holds, only the facts are shown ("18 jours actifs sur 30"), never a streak.
- **Milestones**: each stage passed and each goal achieved is celebrated soberly when it happens (a success haptic and one sentence) and kept on the « Jalons franchis » timeline of the Progression screen.
- **Personal records** by measure (load, best set, reps without a load, hold, duration, distance), read from the user's own sets without any threshold of the app; « Nouveau record » at the end of a session or a « Routine express », with the trophies won.
- The strength trophies stay, in a section of the Progression screen shown only once the user did a movement that has some.
- On the home screen, « Régularité » is always offered; « Jalons franchis » and « Records » show when something happened in the last two weeks.

### Reminders

- Two reminders, each turned on with its time in Réglages → Rappels, kept on the phone: the sessions due today by the cadence of the program days, and the journal in the evening. Off by default; the permission is asked only when one is turned on.
- No reminder on a day where nothing is due, or once it is done; the words only name the user's program days, without reproach. Local notifications only, planned by the app for the next seven days and planned again each time it is opened ([ADR-0005](adr/0005-local-reminders.md)).

### v2: body tracking

- Daily body weight with a weekly average, measurements, progress photos.
- Daily steps from HealthKit.

### Later, maybe

- Calorie and macro calculator (maintenance estimate, deficit or surplus phases).
- Official coach templates, if a partnership exists.
- Apple Watch logging.

### Not planned

- Meal plans, recipes, supplements.
- Social feed, AI coach, cardio tracking. The export can be read by any assistant the user chooses; the app itself gives no advice. It only applies the rules the user entered or imported, shows their text and formulates nothing of its own (principle 7).
- Medical content: the journal records what the user decides to note and pathways apply the rules the user wrote; neither carries a protocol, diagnosis or recommendation.
- Bundling any third-party program, text or video.

## Open questions

- Offline: the app talks to Supabase directly. Gyms often have poor signal; logging a set offline needs a local queue. Decide before v1 ships.
- Where the progression engine runs: proposed in the app (pure TypeScript), see ADR-0001.
- Trophies: keep the body-weight-relative levels per **key lift**, or let a program define its own.
