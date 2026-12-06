---
status: accepted
---

# A program can be archived, and the active program only decides the rotation of its free days

A user keeps several programs side by side ([ADR-0001](0001-programs-as-data.md)) and links some of their days to the stages of a pathway ([ADR-0004](0004-pathways.md)). A program they no longer follow stays in the new session sheet, its days with a cadence stay due on the home screen, in the reminders ([ADR-0005](0005-local-reminders.md)) and in adherence, and deleting it is the only way out, which loses its days. An import also creates programs that nothing makes active. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide that a program can be **archived**: it leaves everything that offers or expects something, and keeps its history. The **active program** stays a single column on the profile, always one of the user's programs not archived, and it only decides the **next day** among its days without a cadence.

## Shape

- **`programs.archived_at`** (`timestamptz`, null for a current program). Archiving and unarchiving are plain updates of that column under the owner's row level security; nothing else changes on the program, its days or its sessions. No backfill: every existing program stays current.
- **An archived program** is never offered in the new session sheet, never expected (home screen "Aujourd'hui", reminders, adherence: `activeDays` in `apps/mobile/lib/pathway/model.ts` leaves its days out, even linked to a current stage) and never the next day. A session of one of its days still opens with its day: a session reads its own program, active or not.
- **The active program** (`profiles.active_program_id`) must be one of the user's own programs and not archived: the trigger `check_active_program` refuses anything else (`22023`). Until now only the foreign key existed, so nothing checked the owner.
- **Archiving the active program** moves it: the trigger `move_active_program` sets `active_program_id` to the oldest other program not archived (`created_at`, `id`), or to null when there is none. Both trigger functions live in `private`, run as the caller (row level security applies) with `search_path = ''`. `private.setup_user` and `private.migrate_legacy` only point a profile at a program of its user that they have just created or converted, so they pass.
- **What the active program decides.** Only the rotation of its days without a cadence: the home screen's "Séance suivante" and the "Suivante" day of the new session sheet. The days **with a cadence** are expected for every program not archived, side by side; under "Aujourd'hui", a day of another program than the active one shows its program's name. Without an active program (or with an archived one in a stale copy), the home screen falls back to the oldest program not archived, and the sheet lists every program not archived under "Programmes".
- **Criteria of a pathway** that name a day of an archived program keep its name and keep counting its done sessions (`criteriaDays`); an archived day expects nothing, so its adherence has nothing left to measure.
- **Program screen.** The menu of a program offers "Archiver" (when another program not archived remains, with a confirmation: "Ses jours ne seront plus proposés ni attendus. L'historique est conservé.") or "Désarchiver"; "Définir comme programme actif" is hidden for an archived program. Archived programs are listed last, marked "· archivé".
- **Export and import.** The export writes `archived: true` on an archived program. The import creates a program of the file archived when it says so and never changes a program that exists. The end of an import offers to follow what it created: "Suivre « X » maintenant ?" with "Rendre actif" for each program created not archived, and "Commencer « Y »" (the pathway's screen) for each pathway created without a history. Nothing is made active or started without a tap.

## Considered options

- **Deleting only.** No new state, but a program's days, slots and prescriptions go with it, and its sessions lose the link to their day. Archiving keeps them for later and for the history.
- **A `current` flag per program** (several programs "followed", none archived). Two notions where one is enough: a program not archived is followed, and the rotation needs exactly one program to start from, which the profile already names.
- **Cadence only for the active program.** Simpler to explain, but a user who follows a parallel track (a pathway's own days in another program) would lose its days from "Aujourd'hui" and from the reminders as soon as another program is active. Every program not archived keeps its days with a cadence.
- **Keeping the active program coherent in the app only.** The app already moves the active program before deleting one, but nothing stops another client, a script or a stale screen from pointing the profile at an archived program or at someone else's. The two triggers make it a rule of the database.

## Consequences

- The migration is additive: an older build ignores the column and keeps listing an archived program as current; it must be pushed before the build that archives ships.
- A stage linked to a day of an archived program expects nothing from that day while the program is archived; unarchiving brings the day back.
- An import never changes the active program by itself, as before; `active` in a file stays ignored.
