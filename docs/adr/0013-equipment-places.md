---
status: accepted
---

# Places pick each slot's variant, and a variant can carry its own dose

A user follows one program in several places: at home with elastic bands and a few dumbbells, at the gym, at the office with nothing. The database already knows what each movement needs (`movements.equipment`, from the library) and lists alternatives on a slot ([ADR-0001](0001-programs-as-data.md)), with `equipment` among their reasons, but the app does not know what the user has where: the slot's movement is proposed everywhere, and the user swaps it by hand each time, with the slot's dose even when the alternative is done otherwise. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide to store **places** with their equipment, to ask **« Où es-tu ? »** at the start of a session and pick each slot's **variant** from what the program already lists, and to let an alternative carry its own **dose**. Nothing is chosen outside the user's program: a slot with nothing possible is said, never replaced (principle 7).

## Shape

- **`places`**: `owner_id`, `name` (1 to 40 characters, unique per user, case ignored: what an import matches on), `equipment` (an array of the keys of `movements.equipment`), `band_levels` (1 to 20), `dumbbell_min_kg`, `dumbbell_step_kg`, `position`. Row level security as every table.
- **`sessions.place_id`** (nullable, `on delete set null`): where the session was done. The trigger `check_place_link` refuses a place of another user. Deleting a place keeps its sessions, without a place.
- **`slot_alternatives`** gets `label`, `set_count`, `rep_min`, `rep_max` (seconds for a timed movement, as `set_prescriptions`), `hold_seconds` and `load_kg` (the band level for an elastic movement), all nullable: a value left out comes from the slot, so every existing alternative keeps doing the slot's dose.
- **`save_program_day`** keeps the rows of the alternatives still listed (dose, label, reason) and moves them to their new position; before, it deleted and inserted them again, which would lose a dose each time a day is saved. Its signature does not change.

## In the app

- **Resolution** (`lib/equipment/resolve.ts`, pure): for each slot, its own movement then its alternatives by position, the first whose equipment the place has. A movement with the body only or without equipment is possible anywhere. Without a place, the slot's own movement: nothing changes for a user who never creates one.
- **« Où es-tu ? »** (`app/(protected)/session-place.tsx`, a sheet): before a program day's session, guided or **Routine express**, for a user with places. The last place used is picked; each slot shows its movement there with a badge « variante Maison »; the slots with nothing possible are listed, and confirmed once more before starting. « Sans lieu » runs the slots' own movements. The place is written on the session.
- **The guided session** puts the place's variants in its draft once ([ADR-0002](0002-session-in-progress-on-device.md): `applyPlaceSwaps`), never over a slot started or swapped by hand; the existing swap stays the manual change. The **Routine express** reads each slot as its variant (`slotAsVariant`), with a « Changer » per exercise. Both use the variant's dose when it has one (`slotWithVariantDose`).
- **Loads** (`lib/equipment/loads.ts`): a target on dumbbells is the closest dumbbell of the place (the lightest plus whole steps, a tie going to the lighter); on bands, the target is a level, one up when the engine raises the load, one down when it lowers it, between 1 and the place's levels. The engine itself ([ADR-0001](0001-programs-as-data.md)) does not change. A variant's own load starts a movement never done.
- **History** stays per movement: each variant is compared with its own last sessions. A **performance criterion** ([ADR-0004](0004-pathways.md)) on a slot's movement also counts a variant done for that slot (`logged_exercises.slot_id`); a criterion on a movement that is itself an alternative counts that movement only.
- **Mon matériel** (Réglages): places and their equipment, the dumbbells and band levels when ticked. A variant's dose is set in the slot's settings, « Variantes ».
- **Import of a program**: the plan compares each slot's equipment with the places (the account's and the file's) and lists, per place, the exercises it cannot do with the program's alternatives possible there, else up to three library movements on the same muscle, as suggestions; nothing is replaced.
- **Export and import** (format version 4, [IMPORT.md](../IMPORT.md)): `places`, an alternative's dose keys, a session's `place`, and `variant_of` on an exercise (read by people, not imported). « Copier pour Claude » says each session's place and « (variante de X) » after an exercise done as a variant.

## Considered options

- **Equipment on the profile, without places.** One list is enough for one place; a user training in two would tick and untick it before each session.
- **The app picks a library movement when the program has no possible alternative.** It would change the user's program without being asked; the library is offered only as suggestions at import time.
- **A variant as a separate slot.** Each place would get its own days, and cadence, adherence and criteria would count them apart; the alternative of one slot keeps one exercise of the program.
- **The dose of a variant as set prescriptions of its own.** Exact for every set, but a second table to edit and import; a variant done otherwise is nearly always a number of sets, a range, a hold or a load, applied to every set.
- **A criterion switch « ce mouvement seulement ».** It would let a criterion on a slot's movement ignore its variants, but needs a column written by `save_pathway`; the rule above covers both cases without it.

## Consequences

- The migration is additive; an older build ignores the new columns and table, and sends the same `save_program_day` calls.
- The places are kept on the device with the queries the guided session reads offline, so its targets keep their rounding without the network.
- A session started before places (or « Sans lieu ») has no place: its slots run their own movements, as before.
