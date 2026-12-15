# Flows

How a user moves through the mobile app: first as built today (screens in `apps/mobile/app/`), then the v1 target from [PRODUCT.md](PRODUCT.md) and [ADR-0001](adr/0001-programs-as-data.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md).

## Today

### Sign in

```mermaid
flowchart LR
  launch[App launch] --> hasSession{Supabase session?}
  hasSession -- yes --> home["Aujourd’hui tab<br/>(protected)/(tabs)/(home)/index"]
  hasSession -- no --> welcome[welcome]
  welcome --> signIn[sign-in: email, Apple, Google]
  welcome --> signUp[sign-up]
  signIn --> home
  signUp --> home
  oauth[auth: OAuth callback] --> home
```

Sign-up runs `private.setup_user` in the database: profile, default exercise types, programs and trophies.

### Train a session

```mermaid
flowchart TD
  home[Home] --> newSession[New session button]
  newSession --> pickType["Pick a session type<br/>3 days: Upper A · Lower · Upper B<br/>2 days: Séance A · Séance B"]
  pickType --> kind{Program day?}
  kind -- "guided (the default)" --> guided["guided-session<br/>set by set: target · rest countdown"]
  kind -- Routine express --> quick[quick-session]
  kind -- "no: free session" --> session
  guided -- "back, or done" --> session["session/[id]: the summary<br/>one main button · Exercices · Détails"]
  session --> resume["Commencer la séance · Reprendre · exercise"] --> guided
  session --> todo["Tap an exercise to do<br/>(a slot with alternatives asks which movement)"] --> log
  session --> add[Ajouter un exercice] --> log["logged-exercise/new<br/>pick exercise type · rep ranges · advice<br/>last performance prefilled · rest countdown"]
  log --> save["save_exercise RPC<br/>exercise + sets in one transaction"]
  save --> trophy{New trophies?}
  trophy -- yes --> alert[Trophy alert] --> session
  trophy -- no --> session
  session --> edit["logged-exercise/[id]: consult, then edit a logged exercise"]
  session --> done["Terminer la séance: sets a guided session left are sent first, then done with its end time"] --> home
```

- « Démarrer » on a program day opens the guided session directly, with the session screen under it (`lib/session/use-start-session.ts`): going back, or finishing, lands on the session screen. A free session opens the session screen.
- The session screen is a summary, top to bottom: the day's name, its date and state (« En cours », « Terminée »); one filled button, « Commencer la séance » (with one sentence on what the guided session does), « Reprendre · <exercise> », « Ouvrir la routine », « Ajouter un exercice » for a free session, « Terminer la séance » once every slot is logged, none once the session is done; « Exercices · n sur m », one list: the exercises logged with their sets, the slots whose sets the guided session still holds on the phone (« en cours », they resume it), then the slots to do in program order with their dose, the first one « Suivant »; a slot to do logs it by hand, a slot with alternatives first asks which movement was done; « Ajouter un exercice » for one outside the program. « Détails » below: the date, the body weight (« Non renseigné » when empty) and the note, the last two opened on a tap. At the foot « Terminer la séance » (when it is not the main button) and « Supprimer la séance ». The list and the button are computed by `lib/session/session-list.ts`.
- The exercise picker only lists exercise types tagged with the session's type.
- Sets are typed into up to four columns of reps and weights; the prescription is shown as text (`4-6`, `Top set puis -10 %…`). The app does not compute targets.
- Body weight is copied from the previous session and editable on the session screen (20 to 400 kg).
- A set takes 1 to 200 reps (1 to 7 200 seconds when timed) and a load of 0 to 1 000 kg with two decimals at most; a value outside is refused under its field, in the set forms and the guided session alike. Only a value typed or changed is checked: a stored value outside these limits (an imported or older set, a body weight) left as it was never blocks a save or the end of a session, and the import stays permissive so an export always reads back.
- « Terminer » never strands a set: what a guided session of this session left on the phone is sent first; when it cannot be, the session stays open, with « Réessayer » or « Terminer sans ces séries » ([ADR-0002](adr/0002-session-in-progress-on-device.md)).
- The guided session shows the slot's **Consignes** behind a « Consignes » button (or its note, when it has none), its effort cap, and a « Tenue » countdown when the set prescribes a hold per rep (the one countdown, [ADR-0007](adr/0007-single-countdown-engine.md)). When the last set of an exercise is done, « effort et ressenti (facultatif) » offers an effort from 0 to 10 and a ressenti in one tap (RAS, Gêne légère, Douleur with a pain from 0 to 10 and a note); « Noter » sends the exercise again with them, « Passer » leaves them empty.

### Run a « Routine express »

```mermaid
flowchart TD
  start["Home or new session sheet: Démarrer a day whose mode is Routine express"] --> quick["quick-session<br/>no body weight, no warm-up"]
  quick --> item["Each exercise: dose · Chrono · Consignes"]
  item --> tick["Tick: the prescription as done"]
  item --> edit["Tap the dose: séries · reps or seconds · tenue · distance · charge"] --> tick
  tick --> finish["Ressenti in one tap (optional) · Terminer la routine"]
  finish --> save["save_exercise for each ticked exercise, then the session done"] --> home[Back]
```

- A program day's « Déroulé » is « Séance guidée » (the default) or « Routine express » (Programme, under the cadence). Starting a day whose mode is Routine express from the home screen or the new session sheet opens the checklist directly (`lib/session/use-start-session.ts`); the session screen of such a day offers « Ouvrir la routine » instead of the guided session.
- A tick records the prescription at the low end of each range; the « Chrono » counts the hold of a rep, else a timed set's duration. Nothing is typed unless the user changes the dose.
- « Terminer la routine » needs one exercise ticked; it saves an ordinary session, so the cadence, adherence and criteria count it. The optional ressenti goes with each exercise saved. A failure keeps the ticks on the screen and « Terminer la routine » retries without writing anything twice. The routine needs the network: it keeps no draft on the phone.

### Around the sessions

- Four tabs, by intent: **Aujourd’hui** (the home screen), **Mon plan**, **Journal** and **Progrès**. **Réglages** is not a tab: the gear at the top right of Aujourd’hui pushes it (`settings`).
- **Aujourd’hui** (`(tabs)/(home)/index`), a few **widgets** chosen by `lib/dashboard/registry.ts` from what the account holds ([ADR-0010](adr/0010-home-widgets.md)), each a small label over one card:
  - **Points de vigilance**, on top whenever a watch rule of a pathway holds: the user's own message, it opens the stage. Never hidden.
  - **One main action**: **Aujourd’hui · 1 sur 2** when the user has program days done n times a day (those days, one row each, "Tous les jours", "2 fois par jour · 1 faite · disponible à 16 h", Démarrer or Reprendre, and "Journal du jour", Remplir opens the journal; a done row is checked, "tout est fait" once they all are), else **Programme** ("Séance suivante", the active program's next day among its days without a cadence), else « Aujourd’hui » with the journal alone.
  - Then three other widgets at most, by how much they matter now: **Mon parcours** (the main pathway's current stage, "Jour 2 sur environ 21 · 1 critère sur 3 rempli", a bar of the criteria met, « Reste pour passer » with the criteria not met yet, the proposal of each pathway under it, one line per track), **Cette semaine** (the days done n times a week, one dot per session expected this week, never counted in today's rows), **Mes sensations** (the pinned indicators, their latest value and their average over 7 days against the 7 before), **Régularité** (the seven days of the week and one sentence, the streak or the active days of the week).
  - "Tout voir" (Mes sensations, Régularité) opens the **Progrès** tab on « Synthèse »: the pinned indicators with their latest value and the comparison with the start, the regularity and the active days per week, the counts of sessions, trophies (opens `trophies`) and body weight, « Résumé de la semaine » (the last 7 days or, with the arrows, one of the 12 weeks before, as plain text: « Copier » or « Partager » through the system's share sheet; `lib/export/week-summary.ts`), and the links to Statistiques and Jour par jour.
  - **Personnaliser l’accueil**, under the widgets: a sheet that shows or hides each widget and moves it up or down, kept on the phone for the account; the main action and the watch rules stay on top. « Revenir à l’accueil par défaut » forgets it.
  - **Copier pour Claude** at the foot (also on Réglages → Exporter and at the foot of a pathway): 7, 14 or 28 days, then « Copier le bilan » puts a short Markdown text in the clipboard, with a light tap and « Copié »: the main pathway and each track with its stage and day, its criteria with their value and state and the watch rules that hold, the changes of stage of the period, the regularity and, for each day with a cadence, its adherence when it was expected the whole period (else the sessions done), the journal day by day in one table, a column per daily indicator, with the period's summary and the comparison with the start, then the sessions done with their exercises and sets. A section with nothing is left out (`lib/export/weekly-summary.ts`). A build without the clipboard module opens the share sheet on the text instead.
  - A widget with nothing to show is left out; a new account without exercises, sessions, indicators or pathways sees "Pour commencer" (write the program, start a journal). The timer is in Réglages, and its pill shows while a countdown runs.
- **Progrès** tab (`(tabs)/progress`), a native segmented control: « Synthèse » (above) and « Séances », the sessions done newest first, each opening its detail where it is edited; « + » in the header starts one. `/progress?view=sessions` opens on the history, and the old `/sessions` link redirects there.
- **Mon plan** tab (`(tabs)/plan`), a native segmented control:
  - « Vue globale »: the plan followed with its first long-term goal not reached; the main pathway as a frieze (its current stage with "Jour 12 / ~28 j · 3/5 critères", the bar of its stages, then every stage in order, each opening `stage/[id]`, « Tout voir » the pathway); each parallel track in a compact card (its current stage, its stages as dots); the goals short, medium then long term with « C’est atteint »; the watch rules of the current stages, the user's words, "en ce moment" when one holds, with the fixed notice; « Gérer » links to Plan et objectifs, Programme and Parcours. A user without a plan is offered « Créer mon plan ».
  - « Séances »: the plan's program days to do now (linked to no stage, or to a current one), each with its program when the plan has several, its cadence ("2× / jour · 3 h entre deux", "3× / semaine", "En rotation") and its mode (Routine express or Séance guidée), then each exercise with its dose ("2 × 5 tenues de 5 s · effort ≤ 4/10"); an exercise opens its Consignes. « Voir les autres étapes » adds the days of the stages that are not current, with their stage. « Modifier le programme » at the foot. `/plan?view=sessions` opens on it.
- **Programme** (Mon plan → Gérer): one chip per program, the active one first and archived ones last ("· archivé"). The menu of the program shown renames it, makes it active, archives it after a confirmation (its days are no longer offered nor expected; archiving the active program makes the oldest other one active), unarchives it or deletes it. The new session sheet offers the active program's days, then the other programs not archived, then a free session.
- **Réglages**, pushed from Aujourd’hui, a grouped list: Entraînement (Mes exercices, Statistiques, Trophées, Minuteur), Journal (Indicateurs, Courbes, Rappels), Données (export and both imports), Compte (Profil, where the account is also deleted, Apparence light / dark / auto, Feedback in a form sheet, Crédits, sign out last).

### Follow a pathway

```mermaid
flowchart TD
  settings["Mon plan: Parcours"] --> list["pathways<br/>main pathway · tracks · archived"]
  list --> create["pathway-edit/new<br/>name · note · baseline period · stages"]
  create --> stageEdit["stage-edit/[id]<br/>indicative length · program days · criteria · groups k of n · watch rules"]
  stageEdit --> global
  list --> global["pathway/[id]<br/>Jour N · timeline · current stage · every stage · tracks"]
  home["Aujourd’hui and Mon plan: current stage of each pathway"] --> global
  global --> start["Commencer: date, note"] --> global
  global --> stage["stage/[id]<br/>each criterion with its value · groups · watch rules · history"]
  stage --> proposal{"Proposal"}
  proposal -- "move on" --> sheet["Transition sheet: summary, date, note"]
  proposal -- "manual criteria left" --> confirm["Confirmer a criterion"] --> stage
  proposal -- "step back or alert" --> later["Plus tard: silenced 7 days"]
  proposal -- "step back" --> sheet
  stage --> manual["Change stage by hand"] --> sheet
  sheet --> transition["Transition saved, dated"] --> global
  stage --> undo["Annuler le dernier passage"] --> stage
```

- The app evaluates the current stage's criteria from the journal and the sessions since the stage was entered, and shows each one in the user's words with its value ("11 jours sur 14 à 6 ou plus", "6 valeurs sur 10 nécessaires"). A manual criterion is only checked by the user.
- A proposal is never applied: moving on, stepping back and an alert all wait for the user. While a watch rule holds, nothing moves on.
- The home screen's "Mon parcours" shows the main pathway's current stage with its criteria met and those left, its tracks, and the proposal of each pathway under it; a watch rule that holds stands on top of the home screen, under « Points de vigilance ». Program days linked to a stage leave "Aujourd'hui" and "Cette semaine" when the stage is left.
- The day-by-day view gives the stage of each pathway on the chosen day and marks the days a stage changed.
- Deleting the current stage is refused: change stage first.
- On a stage, each day of « À faire pendant cette étape » opens on its exercises with their dose ("2 × 5 tenues de 5 s · effort ≤ 4/10"); an exercise opens its movement, its « i » its Consignes. The stage's note is laid out lightly: a line « Titre : » becomes a section title, lines starting with « - » a list.

### Train in several places

```mermaid
flowchart TD
  settings["Settings: Mon matériel"] --> places["places<br/>Maison · Salle · Bureau, each with its equipment"]
  places --> placeEdit["place-edit/[id]<br/>name · equipment · lightest dumbbell and step · band levels"]
  start["Home or new session sheet: Démarrer a program day"] --> where{"Places?"}
  where -- none --> run["Guided session or Routine express, as before"]
  where -- yes --> sheet["session-place: Où es-tu ?<br/>last place picked · each exercise's variant · warning when none is possible"]
  sheet --> run2["Session with the place: badge « variante Maison », the variant's dose, loads of the place"]
```

- The variant of a slot is its own movement, else its first alternative by position, that the place's equipment allows ([ADR-0013](adr/0013-equipment-places.md)). A slot with nothing possible is said before starting and runs its own movement; the user can skip it.
- The guided session can still swap a movement by hand before the slot's first set; the Routine express offers « Changer » on each exercise with alternatives.
- A target on dumbbells is the closest dumbbell of the place; on elastic bands, a level that moves one at a time. A variant's own dose and load (slot settings, « Variantes ») replace the slot's.
- Importing a program lists, for each place, the exercises it cannot do with the program's alternatives possible there, else library movements on the same muscle, as suggestions. Nothing is replaced.

### Follow a plan and its goals

```mermaid
flowchart TD
  settings["Mon plan: Plan et objectifs"] --> plans["plans<br/>plan followed · goals short, medium, long term · other plans"]
  plans --> pick["Plan suivi: pick another plan"] --> plans
  plans --> planEdit["plan-edit/[id]<br/>name · note · programs, pathways, indicators in it · archive"]
  plans --> goalEdit["goal-edit/[id]<br/>title · term · target day · how it is followed"]
  plans --> achieve{"Rule holds, or manual"}
  achieve -- "C’est atteint" --> plans
```

- A plan gathers what the user follows at a time ([ADR-0011](adr/0011-plans.md)). Everything existing was put in « Mon plan »; an item in no plan shows with every plan.
- Each goal shows where it stands in one sentence with a ring: an indicator over a window, sessions or adherence, a stage of a pathway, or nothing to evaluate (the user confirms it). The app says that a rule holds ("règle remplie"); only the user taps « C’est atteint ».

### Reminders

```mermaid
flowchart TD
  settings["Réglages: Rappels"] --> screen["reminders<br/>Séances du jour · Journal du soir<br/>on / off · time"]
  screen -- "turn one on" --> permission{"System permission"}
  permission -- refused --> denied["Notifications désactivées<br/>Ouvrir les réglages"]
  permission -- given --> plan
  change["Session done · journal value · stage · cadence · setting<br/>app opened · midnight"] --> plan["Plan the next 7 days<br/>nothing due or done: no reminder"]
  plan --> scheduled["Local notifications reminder:*"]
  scheduled -- "tap, sessions" --> home[Home]
  scheduled -- "tap, journal" --> journal[Journal tab]
```

- The sessions reminder names the program days due that day ("« Jour A » : 1 sur 2 aujourd'hui."); a day waiting for its minimum delay moves the reminder to when it ends, the same day.
- The journal reminder only comes when the day's journal is not complete.
- An old build without the notifications module shows that an update is needed. Signing out cancels every reminder and forgets the settings.

### Export and import

```mermaid
flowchart TD
  settings[Settings] --> export["export<br/>JSON (everything) · CSV (journal)"]
  export --> share[Share sheet: Files, mail, another app]
  settings --> importJson["import<br/>Importer des données"]
  pathwaysList["pathways: Importer un parcours"] --> importJson
  settings --> importCsv["import-journal<br/>Importer un journal"]
  importJson --> source{"File picker or pasted text"}
  importCsv --> source
  source -- JSON --> check["Shape checked<br/>errors with their path"]
  check --> plan["Names resolved against the account<br/>plan per kind: to write, already there, warnings<br/>journal values noted differently: keep or replace"]
  plan -- "nothing new" --> upToDate["Rien à importer"]
  plan --> run["Importer: steps written one by one, progress<br/>journal in batches of 500, sessions 10 at a time"]
  run --> followUp["Import terminé<br/>Suivre « X » maintenant ? · Rendre actif<br/>Commencer « Y »"]
  followUp -- "Rendre actif" --> active["Active program: its next day on Home"]
  followUp -- "Commencer « Y »" --> pathway["pathway/[id]: Commencer"]
  followUp --> pathways[Voir mes parcours]
  source -- CSV --> columns["One card per column:<br/>an indicator, Créer un indicateur, Ignorer"]
  columns --> preview["Values to write, already noted, kept,<br/>refused with line and reason"]
  preview --> write["Importer: batches of 500 upserts"] --> journal[Ouvrir le journal]
```

- The JSON import reads the file format of [IMPORT.md](IMPORT.md), or the app's complete export, which also brings back the journal, the settings of library movements and the sessions with their sets (trophies follow from the sets). What is already in the account is reused or left as it is, and the plan says so per kind; importing the same file again, or into the account it came from, writes nothing. A journal value noted differently is kept unless "Remplacer" is chosen. A transition to a stage deleted since is left out with a warning. A run cut short is completed by importing the same file again.
- At the end, each program the import created (not archived) is offered with "Rendre actif", and each pathway it created without a history with "Commencer « Y »". Nothing is made active or started without a tap.
- The CSV import never clears a value; a value noted differently is kept unless "Remplacer" is chosen.
- Choosing a file needs a build with `expo-document-picker`; pasting the text works in every build.

### Delete the account

```mermaid
flowchart TD
  settings["Settings: Profil"] --> button["Supprimer mon compte"]
  button --> alert{"Alert: everything is deleted for good<br/>export first"}
  alert -- Annuler --> settings
  alert -- Continuer --> word["Pour confirmer, tape SUPPRIMER"]
  word -- Annuler --> settings
  word -- "word typed" --> rpc["delete_account RPC<br/>one transaction"]
  rpc -- "no connection or server error" --> error["Compte non supprimé: nothing deleted<br/>still signed in, try again"]
  rpc -- done --> clear["Sign out: query cache, drafts, timer and rest,<br/>reminders, export files cleared"]
  clear --> welcome[welcome]
```

- Everything the account owns is deleted: programs, sessions and sets, its movements and settings, trophies, journal, pathways, feedbacks, and its rows from the Mongo era. Library movements and other accounts are untouched ([ADR-0009](adr/0009-account-deletion.md)).
- The same email can sign up again and starts with a new, empty account; the old credentials no longer sign in.
- An account created with Apple: the alert says where to remove the app's access to the Apple ID in the iPhone's settings; the app cannot revoke it itself.

## v1 target

### Set up a program

```mermaid
flowchart TD
  start[First launch or Programme screen] --> pick{"Start from"}
  pick -- template --> copy[Copy a program template]
  pick -- blank --> write["Write a program:<br/>program days → slots → set prescriptions"]
  copy --> choices["Make the choices<br/>e.g. squat or leg press, which decides slot 2"]
  write --> choices
  choices --> schedule[Optional: preferred weekdays]
  schedule --> ready[Program active]
```

Editing a program never rewrites history: performances belong to movements, and past sessions keep the program day they were done on.

### Train a session

```mermaid
flowchart TD
  home[Home: next program day suggested] --> start[Start session]
  start --> bw[Confirm body weight]
  bw --> slot[Current slot: movement, image, tempo, setup notes]
  slot --> warm{First heavy slot?}
  warm -- yes --> ramp[Warm-up ramp generated from the top set target] --> set
  warm -- no --> set
  set["Set card: target load × reps<br/>from last performance + progression rule"] --> logSet[Log load and reps]
  logSet --> rest[Rest timer starts automatically]
  rest --> more{More sets in slot?}
  more -- yes --> set
  more -- "no, finisher" --> fin["Finisher: drops · cheat reps · switch · mini-sets"] --> nextSlot
  more -- no --> nextSlot{Next slot}
  nextSlot -- "superset partner" --> set
  nextSlot -- "next slot" --> slot
  nextSlot -- "day done" --> finish["Finish: summary, new records, trophies"]
```

- Validating a set is the main action and starts the rest; the next set's target is already on screen.
- A superset alternates its two slots with the prescribed short rest; a unilateral slot rests after each side.
- With no history on a movement, the set card is in **calibration**: no target, a hint to start light.
- A killed app offers to resume the session where it was; the rest keeps counting from its stored start ([ADR-0002](adr/0002-session-in-progress-on-device.md)).
- Built so far: targets with their stagnation and deload, the set queue (supersets, sides), the warm-up ramp before key lifts (from the empty bar to the first target), finishers after the last set (drop sets, cheat reps, a switch, mini-sets), swapping to an alternative before a slot's first set, the rest with its notification, the device draft and resume.

### Swap a movement

```mermaid
flowchart LR
  slot[Slot] --> why{Reason}
  why -- "equipment taken" --> once[Alternative for this session only]
  why -- "pain or preference" --> keep[Alternative until changed back]
  why -- stagnation --> stag[Alternative suggested by the app]
  stag --> back["Back to the original movement later:<br/>target restarts about 5 % lower"]
```

**Stagnation**: three sessions at one load where none beat the one before (no more load, no more reps on any set); missing the bottom of the range alone is not stagnation. The next target is a **deload**, about 10 % lighter (the same target, explained, where a lighter load makes no sense), and on a key lift the guided session also suggests the slot's alternative for a stagnation; the lifter accepts or ignores it. Coming back to the original movement after an alternative (about 5 % lower) is not built yet. The rules are in [ADR-0001](adr/0001-programs-as-data.md), "Note (2026-12-07)".

### Track the body (v2)

- Morning body weight, daily, with a weekly average; the last value prefills a session.
- Measurements and progress photos, every few weeks.
- Steps from HealthKit.
