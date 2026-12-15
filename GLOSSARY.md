# Hero App

A strength training logbook that runs a user's program: it proposes each set's target, records what was lifted, and computes the next target. Beside it, a journal follows what the user chooses to note day after day, and pathways follow the stages of a plan the user writes over weeks. Terms in English are canonical; the French words lifters use are listed under _Avoid_ when they name the same thing.

## Plans

**Plan**:
What a user follows at a time, gathering programs, pathways, indicators and **goals** ([ADR-0011](docs/adr/0011-plans.md)). A user can have several; the app shows one, the plan followed. A program, a pathway or an indicator in no plan shows with every plan. An archived plan is no longer followed and keeps its goals. UI: "Plan", "Mon plan", "Plan suivi".
_Avoid_: program (training days), pathway (stages), protocol, space, project

**Goal**:
What a user aims at in a plan, short, medium or long term, with a title, an optional target day (displayed, never read to decide) and how the app follows it: a value of an **indicator** over a window, a number of sessions or an **adherence**, a **stage** of a pathway reached, or nothing (the user confirms it). The app shows where it stands and that its rule holds ("règle remplie"); only the user marks it reached. UI: "Objectif", "Court terme", "Moyen terme", "Long terme", "C’est atteint".
_Avoid_: criterion (a stage's rule), target (a set's proposed load), milestone, challenge

## Movements

**Movement**:
A way of moving a load, independent of any program, such as "incline bench press, barbell". History, records and trophies belong to a movement.
_Avoid_: exercise type, exercice

**Library movement**:
A shared, read-only movement every user can pick, imported mostly from free-exercise-db, with a few added alongside their illustrations. Its images have an **image source**. A movement the user creates is a custom movement. UI: "Bibliothèque" / "Mes exercices".
_Avoid_: default exercise, preset

**Image source**:
Where a library movement's images come from, with its license (`movement_image_sources`): free-exercise-db photos, open-exercise-illustrations (CC0) or Wikimedia Commons (CC BY-SA, author credited). The app credits it with the images and lists every source in the credits screen. UI: "Crédits".
_Avoid_: copyright, attribution (for the source itself)

**Measure**:
Whether a movement's sets count repetitions or seconds (a plank, a hang). For a timed movement, the rep range of its sets is a range of seconds.
_Avoid_: exercise type, tracking type

**Load type**:
How a movement's load is counted: an external load, body weight plus an added load (weighted pull-ups, dips), body weight minus an assistance, or no load at all (a mobility drill, a hold). A movement with no load is logged at 0 kg and never gets a load target: it progresses on its repetitions or seconds. UI: "Sans charge".
_Avoid_: lest (for the added load itself, say "added load")

**Increment**:
The smallest load step available for a movement at the user's gym, such as 2.5 kg on a barbell or 2 kg between dumbbells.
_Avoid_: step, palier

**Equipment**:
What a movement needs, one key of the library's list (`movements.equipment`: barbell, dumbbell, bands, cable, machine…). A movement done with the body only, or without equipment said, needs nothing and is possible anywhere. UI: "Matériel".
_Avoid_: gear, apparatus

**Place**:
Where the user trains (« Maison », « Salle », « Bureau ») and the **equipment** they have there, with the number of **band levels**, the lightest dumbbell and the step between two dumbbells. A user can have none: sessions then run the slot's movement, as before. UI: "Mon matériel", "Lieu". In code: `places`, ADR-0013.
_Avoid_: location, gym (for a place in general)

**Band level**:
The load of a movement done with elastic bands at a place with **band levels**: a whole number from 1 (the lightest) to the place's count, noted in place of kg, and raised or lowered one level at a time. UI: "Niveau d’élastique".
_Avoid_: resistance, band kg

## Programs

**Program template**:
A reusable program definition that a user can copy, such as "3 days: Upper A, Lower, Upper B".
_Avoid_: plan, routine

**Program**:
A user's own copy of a program template, with their choices made and free to edit.
_Avoid_: programme

**Active program**:
The one program, never archived, whose **next day** is suggested on the home screen and first in the new session sheet. It only decides the rotation of its days without a cadence: the days with a **cadence** of every program not archived are expected side by side. A user can keep several programs and start a session from a day of any of them; a session always runs the program of its day. Archiving the active program makes the oldest program not archived active. UI: "Définir comme programme actif", "· actif".
_Avoid_: current program, main program

**Archived program**:
A program the user no longer follows: its days are no longer offered in the new session sheet, never expected (home screen, **reminders**, **adherence**) and never the **active program**. Its sessions, its days and its history stay, an old session still opens with its day, and it can be brought back. UI: "Archiver", "Désarchiver", "Programme archivé", "· archivé".
_Avoid_: deleted, inactive, old program

**Program day**:
One of a program's training days, with its ordered slots.
_Avoid_: session type, séance type, split

**Next day**:
The program day suggested for the next session: the one after the day of the most recent session of the program, in the program's order, back to the first after the last.
_Avoid_: next workout, rotation

**Cadence**:
How often a program day is meant to be done: free (it comes in the program's order, as the **next day**), n times a day, or n times a week (Monday to Sunday), with an optional minimum delay in hours between two of its sessions. On the home screen a day done n times a day is a row of "Aujourd'hui", counted in its "1 sur 2"; a day done n times a week is a row of "Cette semaine" with one dot per session expected, never counted in the day. An **indicator** also has a cadence (daily or weekly): how often it is noted. UI: "Cadence", "2 fois par jour", "3 fois par semaine, 48 h entre deux".
_Avoid_: frequency, schedule, routine (for the setting itself)

**Slot**:
A position in a program day that one movement fills, with the sets it prescribes.
_Avoid_: program exercise, exercise

**Choice**:
A slot that offers several movements, where the user picks one for the whole program; a choice can decide another slot's movement (trap bar deadlift first, so lunges second).
_Avoid_: option, variant

**Alternative**:
A movement that may replace a slot's movement for a while, for a stated reason: equipment, preference, pain, stagnation or poor mind-muscle connection. It can carry its own **dose** and a label; a value it does not give comes from the slot.
_Avoid_: substitute, swap

**Variant**:
The alternative actually done in place of a slot's movement in a session: picked by the **place** at the start of the session (the slot's movement first, then its alternatives by position, the first one the place's equipment allows) or by hand before the slot's first set. Done with the alternative's own dose when it has one. History and targets stay per movement, so each variant is compared with itself. UI: badge « variante Maison ».
_Avoid_: substitute, swap (for the one done)

**Key lift**:
A slot whose progression is the priority of its program day, usually a heavy compound movement done first.
_Avoid_: main lift, exo clé

**Consignes**:
A slot's instructions as the user wrote them, part by part, every part optional: starting position, execution, what to feel, errors to avoid, stop rule, progression. The slot's note stays and is shown after them. Opened from the guided session, the **Routine express**, the program and a stage's days; never written by the app. UI: "Consignes", "Position de départ", "Exécution", "À sentir", "Erreurs à éviter", "Critère d'arrêt", "Progression". In code: `slots.cues`.
_Avoid_: tips, coaching, instructions (in the UI)

**Effort cap**:
The highest effort out of 10 the user wrote for a slot, shown with its dose ("effort ≤ 4/10"). The app displays it and never acts on it. UI: "Plafond d'effort". In code: `slots.effort_cap`.
_Avoid_: RPE cap, intensity limit

**Dose**:
What a slot asks for in one line: its sets and their range, the **hold** of each rep, a duration or a distance, then its effort cap and rest ("2 × 5 tenues de 5 s · effort ≤ 4/10", "3 × 8–12 · repos 1 min 30 s", "3–5 min", "2 × 20 m").
_Avoid_: volume, prescription (in the UI)

## Sets

**Set prescription**:
What one set of a slot asks for: a rep range, a load relative to the previous set, the rest after it, and if wanted the **tenue** of each rep or a distance.
_Avoid_: set target (a target is computed, a prescription is written)

**Tenue**:
How long each rep of a set is held, in seconds, written in its **set prescription** ("5 tenues de 5 s"). The guided session and the **Routine express** offer a countdown of that length (the one countdown, ADR-0007), and the logged set keeps it. A set may also prescribe a distance in meters instead of reps. In code: `set_prescriptions.hold_seconds`, `distance_m`.
_Avoid_: hold time, isométrie, maintien

**Rep range**:
The number of repetitions a set aims for, such as 6-8.
_Avoid_: fourchette, rep goal

**Set scheme**:
The pattern formed by a slot's set prescriptions: top set with back-off sets, straight sets, or ascending sets.
_Avoid_: technique, méthode

**Top set**:
The first and heaviest working set of a slot, in its lowest rep range.

**Back-off set**:
A set after the top set, lighter by a percentage (usually about 10 %) and in a higher rep range.

**Straight sets**:
Sets that share one load and one rep range.
_Avoid_: séries classiques

**Ascending sets**:
Sets whose load goes up by a fixed step while the rep range goes down.
_Avoid_: progressive sets, pyramide montante

**Working set**:
A set that counts toward performance and progression.

**Warm-up set**:
A lighter set done before the first working set of a movement; it never counts toward performance.

**Warm-up ramp**:
The sequence of warm-up sets from the empty bar to near the working load, with fewer reps as the load rises.
_Avoid_: gammes montantes

**Finisher**:
An extension of a slot's last set beyond failure: drop sets, cheat reps, a switch or mini-sets.
_Avoid_: intensification technique

**Drop set**:
A continuation of a set at a lower load with no rest, repeated once or twice.
_Avoid_: dégressive, strip set

**Cheat reps**:
Extra repetitions after strict failure, helped by body momentum, on an isolation movement only.
_Avoid_: triche

**Switch**:
A continuation of a set, after failure, on an easier movement that works the same muscle (lateral raises into upright rows).
_Avoid_: mechanical drop set

**Mini-sets**:
Short sets of the same movement separated by about ten seconds, counted as one set.
_Avoid_: méga série, rest-pause, cluster

**Superset**:
Two or more slots done alternately, round by round, with a short transition between the movements and the full rest after each round. A slot whose partners are all removed is no longer in a superset.

**Round**:
In a superset, one set of each of its slots, done back to back (A1 then B1).
_Avoid_: circuit, tour

**Rest**:
The pause after a set before the next one; for a unilateral movement it can be taken after each side.
_Avoid_: repos, timer

**Timer**:
A countdown the user starts on their own, from the timer screen or the exercise screen; it is kept on the phone, announced when it ends, and runs on the same engine as the rest.
_Avoid_: stopwatch, chrono

**Tempo**:
The prescribed speed of a repetition's phases, such as a two-second hold at the top.

## Progression

**Performance**:
The loads and repetitions logged for a movement in one session.
_Avoid_: result, perf

**Target**:
The load and repetitions proposed for a set, computed from the last performance and the slot's progression rule. It is kept with the logged set, with its reason (load up, same load, derived from the previous set, calibration; a deload is kept as derived and a stall as same load).
_Avoid_: objective, goal

**Progression rule**:
The rule that decides when a set's target goes up: each set on its own once it reaches the top of its rep range, all sets together once they are all in the upper half of the rep range, reps then load (one more rep each session up to the top of the range, then the load goes up and the reps go back to the bottom), or duration (the seconds held go up by the slot's step, set by the user, once every set held its target). Manual: the target never moves. UI: "Par série", "Toutes les séries", "Reps puis charge", "Durée", "Manuelle".
_Avoid_: double progression (too vague)

**Stagnation**:
A slot whose last three sessions at one load never beat the session before: no more load and no more reps on any set. Missing the bottom of the rep range alone is not stagnation; on a key lift, the app also suggests its alternative. The app cannot see sleep or food: they are the lifter's to judge.
_Avoid_: plateau

**Deload**:
The answer to a stagnation: the next target about 10 % lighter, rounded down to the movement's increment, after which the progression resumes. UI: « on allège pour repartir ».
_Avoid_: décharge, reset

**Calibration**:
The first sessions on a movement without history, used to find working loads, starting light.

## Sessions

**Session**:
One training occurrence on a date, for one program day, with the lifter's body weight.
_Avoid_: workout, séance, training

**Où es-tu ?**:
The sheet that opens before a program day's session, guided or **Routine express**, for a user with **places**: one tap on the place, the last one used already picked, shows each slot's **variant** there and says which slots have nothing possible before starting. The place is kept on the session (`sessions.place_id`). « Sans lieu » runs the slots' own movements.
_Avoid_: location picker

**Guided session**:
A session run set by set from its program day: the app shows the next set and its target, starts the rest when a set is done, and keeps the session on the phone until each logged exercise is saved. The default **execution mode** of a program day.
_Avoid_: live workout, active workout, mode guidé

**Routine express**:
The other **execution mode** of a program day, for short routines done often: a checklist of the day's slots with no body weight, no warm-up and no target. Each exercise is ticked with its **dose** as prescribed (the low end of a range), editable in one tap, with a « Chrono » for its **hold** or duration and its **Consignes**; « Terminer la routine » saves an ordinary session, so its cadence, adherence and criteria count it. In code: `program_days.execution_mode = 'quick'`, screen `quick-session`.
_Avoid_: quick mode, micro-routine, checklist mode

**Execution mode**:
How a program day's session runs: **guided session** (the default) or **Routine express**. UI: "Déroulé".
_Avoid_: session type, mode

**Effort**:
How hard an exercise (or a set) felt, from 0 to 10, noted by the user if they wish at the end of an exercise in the guided session. In code: `logged_exercises.effort`, `logged_sets.effort`.
_Avoid_: RPE, intensity

**Ressenti**:
How an exercise felt, in one tap — « RAS », « Gêne légère » or « Douleur » — then, if wanted, a pain from 0 to 10 and a note; always optional, recorded as written and never interpreted. In code: `logged_exercises.feel` (`level`, `pain`, `note`, other keys kept). With a **tolerance**, two short yes / no answers: « Revenue en N min ? » (`recovered`) and « Plus forte le lendemain ? » (`worse_next_day`, which can be answered later from the logged exercise).
_Avoid_: sensation, feedback, symptom

**Tolerance**:
The effort limits the user wrote for a slot — a local pain at most X/10, back down within N minutes, not stronger the next day — and the consequence they wrote for when a **ressenti** goes past them. The app compares the ressenti to the limits and shows that consequence word for word, nothing of its own; a limit not answered yet leaves the tolerance unknown. A **performance criterion** can count only the sessions within it. In code: `slots.tolerance`, `lib/session/tolerance.ts`. UI: "Tolérance", "Douleur locale ≤ 3/10, revenue en 30 min au plus, pas plus forte le lendemain", "Sans dépasser la tolérance".
_Avoid_: pain threshold, limit, safety rule

**Logged exercise**:
A movement performed in a session, with its logged sets and comment.
_Avoid_: exercise user

**Logged set**:
One set as actually performed: kind (warm-up or working), load, repetitions, side, when it was done, and any finisher parts.

## Tracking

**Body weight**:
The lifter's weight, measured in the morning; it scales trophies and body-weight load types.

**Trophy**:
A level reached on a key lift movement, defined as repetitions at a multiple of body weight. The Progression screen only shows them once the user won one or logged a working set on a movement that has some. UI: "Trophées force".
_Avoid_: achievement, badge

**Personal record**:
The user's own best on a movement for one kind of measure, read from their working sets: the heaviest load, the best set (load × reps), the most reps without a load, the longest hold, the longest timed set, the longest distance. Never measured against a threshold of the app. A session sets a new one when it beats every earlier session of the movement; the first time a movement is done sets none. UI: "Records", "Nouveau record", "Charge max", "Meilleure série", "Plus longue tenue".
_Avoid_: PR, best, high score

**Trophy tier**:
The rank of a trophy, from the first to the last: argent, or, platine, diamant, maître, grand maître, challenger (`trophy_type` silver … challenger). UI: « Trophée d’or », « le trophée de platine », always through `lib/trophies.ts`.
_Avoid_: the English names on screen, niveau (the level is the tier's number)

## Journal

**Journal**:
The daily record of the user's indicators, entered day by day and read as charts. It is separate from sessions: a day of the journal needs no training. UI: "Journal".
_Avoid_: diary, log, tracker, suivi

**Indicator**:
Something a user chooses to note regularly, defined by them: a name, a kind (a bounded whole note, a free number with a unit, yes / no, or one choice among a list), and whether it is noted every day, every week, or as a **check** every n days. An archived indicator is no longer entered but keeps its history. The kind named `choice` in the data model is unrelated to a slot's **choice**. UI: "Indicateur".
_Avoid_: metric, question, symptom, tracker

**Check**:
An indicator noted every n days (2 to 365), such as a measure taken once a month. It is open again from the n-th day after its last entry and is never late: it counts neither in the day's journal nor in the reminders. UI: "Bilan", "Tous les 28 jours", "prochain bilan à partir du 12 janvier".
_Avoid_: test, assessment, late, overdue

**Conditional indicator**:
An indicator asked only on the days a session of a given program day was done, on the days with any session (done or in progress), or when a given yes / no indicator is « oui ». Elsewhere it is neither shown nor missing: the day's journal is complete without it. In code: `ask_after_program_day_id`, `ask_on_session_day`, `ask_if_indicator_id`, one at most. UI: "Demander après une séance de « Jour 1 »", "Jours de séance", "Demander quand « Indicateur A » vaut oui".
_Avoid_: optional indicator, sub-question

**Indicator period**:
The days an indicator is asked between, both included, either end optional: for an observation of a few days. Before or after it the indicator is neither shown nor missing; its values stay in the history. It combines with a condition. In code: `indicators.ask_from`, `ask_until`. UI: "Période", "À partir d’un jour", "Jusqu’à un jour", "du 3 déc. au 10 déc.".
_Avoid_: window, campaign, temporary indicator

**Multiple choice**:
A choice indicator where several of its boxes can be ticked the same day; each ticked option counts in the statistics. In code: `indicators.multiple`, `indicator_entries.value_choices`. UI: "Plusieurs réponses possibles".
_Avoid_: tags, checklist

**Indicator help**:
A short text, 500 characters at most, the user writes to explain an indicator's name in their own words (a technical word, how to measure it). It opens from a discreet « i » next to the name in the journal, Progrès → Synthèse, the charts and the day-by-day view; no help, no button. The app ships no text of its own. In code: `indicators.help`, `components/indicator-help.tsx`. UI: "Aide", "Aide sur « Indicateur A »".
_Avoid_: tooltip, description, definition

**Pinned indicator**:
An indicator shown first in Progrès → Synthèse, with its latest value and compared to its beginning; two at most. UI: "Épingler", "Indicateurs épinglés".
_Avoid_: favorite, key metric

**Entry**:
The value of one indicator on one calendar day, the user's local day. There is at most one per indicator and day; a weekly indicator has its entry on the Monday of the week.
_Avoid_: log, record, measurement, answer

## Regularity

**Active day**:
A calendar day, the user's local day, with at least one done **session** or one value of a daily **indicator**. A day without either is only empty: it is never shown as missed. UI: "Jour actif", "24 jours actifs sur 30".
_Avoid_: training day, workout day, completed day

**Streak**:
The number of active days in a row up to today. It counts up to yesterday until today is active, so it never breaks before the day is over. The day-by-day view shows the month's best one; the home screen and the Progression screen show the **regularity** instead. UI: "Série", "meilleure série".
_Avoid_: chain, combo

**Complete day**:
A day where everything the plan expected of it was done: each program day done n times a day reached its count, and each daily indicator was noted. A day that expected nothing is neither complete nor missed. Today counts once it is complete. UI: "Journée complète", "5 journées complètes d’affilée".
_Avoid_: perfect day, success

**Complete week**:
A week where each program day done n times a week reached its target (its share for a week it started in) and each weekly indicator was noted. The current week counts once it is complete. UI: "Semaine complète · 3 sur 3 cette semaine", "4 semaines complètes d’affilée".
_Avoid_: perfect week

**Regularity**:
How constant the user is against what their plan expects, not against a session every day: the complete day and week, the complete days or weeks in a row, and the active days of the last 30. While a **watch rule** holds, no streak is shown, only the facts ("18 jours actifs sur 30"). UI: "Régularité".
_Avoid_: consistency score, discipline

**Adherence**:
How many of the sessions a program day's cadence expected over a period were done, each day or week capped at what it expected, so an extra session never makes up for a missing one. UI: "12 sur 14 prévues".
_Avoid_: compliance, observance

**Milestone**:
A stage passed (an advance, a jump to a later stage, the end of a pathway) or a goal the user marked as achieved, on the « Jalons franchis » timeline of the Progression screen, newest first. A start or a step back is none, and an undone transition leaves the timeline. Celebrated soberly at the moment it happens. UI: "Jalons franchis", "Jalon franchi", "Objectif atteint".
_Avoid_: badge, achievement, level up

**Reminder**:
A local notification at a time the user chose, on a day where something is due: the sessions of the program days due that day, or the journal not yet complete. Never sent once it is done. UI: "Rappel".
_Avoid_: alert (a pathway's watch rule), notification (the mechanism), nudge

## Home

**Widget**:
A block of the home screen that shows itself only when the account has something for it: the watch rules that hold (always on top), the one main action (the routines of the day, else the next session), then the stage of the pathway, the week, the pinned indicators, the regularity, the milestones and the records of the last two weeks. The user can hide them or change their order, on the phone. UI: "Personnaliser l’accueil", "Mes sensations", "Régularité", "Jalons franchis", "Records".
_Avoid_: card (for the block as a whole), tile, dashboard item

**Summary for Claude**:
A short Markdown text of the last 7, 14 or 28 days (stage and criteria, watch rules, journal day by day, sessions with their sets) copied to the clipboard, to paste into a conversation with an assistant. Not a backup: the complete export is the JSON. UI: "Copier pour Claude", "Copier le bilan", "Copié".
_Avoid_: report, weekly export, bilan médical

**Week summary**:
Seven days as compact plain text to copy or share with a coach: where each pathway stands, each daily indicator's average (or count of « oui ») with the days filled, the watch rules that held and on which days, the sessions of each program day against its cadence with the top load per movement and the minutes, the latest weekly or periodic values of the last 28 days, and a « Remarques : » line for the user. The last 7 days by default, or one of the 12 weeks before. UI: "Résumé de la semaine", "Copier", "Partager".
_Avoid_: bilan, rapport

## Pathways

**Pathway**:
An ordered series of **stages** a user follows over weeks or months, written or imported by them, with the rules to move from one stage to the next. A user can follow several: the first one is the main pathway, the others are parallel tracks. Its history is a list of **transitions**. UI: "Parcours", "Parcours principal", "Piste".
_Avoid_: protocol, plan (a plan gathers pathways), program (a program is training days), phase

**Stage**:
One step of a pathway, with an indicative length, a note, the **program days** to do while it is current and its **criteria**. The current stage is the one the last transition went to. A program day linked to stages is only expected while one of them is current. UI: "Étape", "Étape en cours", "Jour 15 sur environ 21".
_Avoid_: phase, level, palier, week

**Criterion**:
A rule of a stage the app evaluates exactly as the user wrote it: a value of an **indicator** over a window of days, a number of sessions or the **adherence** of program days, a minimum number of days in the stage, a **performance criterion**, or a sentence the user confirms themselves (manual: never checked by the app). Its result is met, not met, insufficient data (too few values to conclude), to confirm or confirmed, with a sentence such as "11 jours sur 14 à 6 ou plus". Windows never reach back before the day the stage was entered. UI: "Critère", "Pour passer à la suite".
_Avoid_: condition, goal (a plan's aim), requirement, objective

**Performance criterion**:
A criterion on a movement: one session holds n working sets that reach a number of reps, a duration or a load, since the stage began or over a window of days. Its current value is the best session, said without judgement. UI: "« Exercice B » : 3 séries d’au moins 20 répétitions", "Actuel : 3×18 sur 3×20".
_Avoid_: test, max, record (a **trophy** is a record)

**Criterion group**:
Criteria of a stage of which at least k must be met ("k of n"). A stage can be passed when every criterion outside a group and every group are met. With k = 1 it reads « A ou B », each with its state. UI: "Au moins 2 sur 3", "2 sur 3 remplis, 2 requis", "Un au choix : rempli".

**Reference**:
What a criterion compared to a reference reads its value against: the pathway's fixed period, or a **rolling reference**, the mean or the median of the n days before (before the window, or before each day for **days in a row**), without the days a chosen yes / no indicator is « oui ». A rolling reference can be read further back, leaving a gap before the window, and **capped** at the fixed period's mean plus a margin, so a slow rise cannot lift it. UI: "Écart avec la référence", "la médiane des 14 jours précédents (sans les jours « Indicateur B »)", "la moyenne des 14 jours précédents, 7 jours plus tôt (au plus la période de référence +1)".
_Avoid_: baseline in the UI, normal, average day

**Days in a row**:
A criterion or a watch rule whose condition must hold k days in a row (each day's value, or its difference with the reference). The state starts that day and lasts until an end condition held its own days in a row, or without one, until the first day the condition no longer holds; a day without a value breaks a run but never ends the state. UI: "2 jours de suite", "jusqu’à +1 ou moins 2 jours de suite", "Depuis le 3 déc."
_Avoid_: streak (a streak counts active days), flare
_Avoid_: block, rule set

**Watch rule**:
A criterion read the other way: when it holds, the app shows the user's own message and either raises an alert or proposes to step back to the previous stage; nothing moves on while one holds. It applies to one stage or to every stage of the pathway. UI: "Point de vigilance".
_Avoid_: warning, red flag, alarm, symptom

**Pathway reminder**:
A checkpoint the user writes on a pathway, due a given day of it counted from its start (« Jour 43 »): from that day on it stands on the pathway screen and in « Mon parcours » on the home screen until the user says it is done. Never read to decide anything. In code: `pathway_reminders`, `lib/pathway/reminders.ts`. UI: "Rappels", "Nouveau rappel", "Jour du parcours", "Fait".
_Avoid_: alarm, notification (a **reminder** of ADR-0005 is a local notification), milestone (the history's transitions)

**Episode**:
A run of **episode days**: days on which one of the watch rules a criterion names was triggered, or a chosen yes / no indicator was « oui ». An episode criterion or watch rule counts the episode days of a window, measures the current episode, or counts the episodes that began in a window; it needs enough days with something noted before it concludes. UI: "Aucun jour d’épisode sur 14 jours (« Hausse A » déclenché, ou « Indicateur B » à oui)", "Épisode depuis le 27 juin (3 jours)", "3 épisodes commencés (3 requis)".
_Avoid_: flare, crisis, relapse (the app names no condition)

**Transition**:
A dated change of stage the user confirmed: start, move on, step back, jump to another stage, or finish. It keeps the stage's name and, when the app had proposed it, the reasons shown then. The last transition can be undone. UI: "Passage", "Commencer le parcours", "Passer à Étape 2", "Annuler le dernier passage".
_Avoid_: promotion, progression (a **progression rule** is about loads), level up

**Proposal**:
What the app suggests from the evaluation of the current stage: move on, confirm the manual criteria left, step back, or an alert. It is computed on screen, never stored and never applied: the user confirms a transition or chooses "Plus tard". UI: the card on the stage screen, with "Plus tard".
_Avoid_: recommendation, advice, decision

**Baseline**:
A period of days a pathway compares to: a criterion can compare the average of an indicator to its average over the baseline rather than to a fixed value, as a difference in the indicator's unit or as a percentage of the baseline average. UI: "Période de référence", "Écart en %".
_Avoid_: reference values, normal, starting point
