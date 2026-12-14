---
status: accepted
---

# The home screen is a list of widgets resolved on the device, arranged by the user on the phone

The home screen grew one section per feature (the day, the week, the next day, the pathway, the regularity). An account that only lifts and one that follows a pathway with daily routines and a journal need different things first, and both asked « par quoi je commence ? ». A field on the program saying « rééducation » or « force » would break on the first mixed account. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide that the home screen is a list of **widgets** from a static registry, each deciding from the data the screen already read whether it has something to show, and resolved in a fixed shape: a watch rule that holds on top, then one main action, then three other widgets at most. The user can hide them and change their order; the choice is kept on the phone.

## Shape

- **A pure registry** (`apps/mobile/lib/dashboard/registry.ts`). A widget has an id, its French title, a slot (`alert`, `primary`, `secondary`), `isAvailable(ctx)` and `defaultPriority(ctx)`, pure functions of a `DashboardContext` (the home plan of `lib/pathway/home.ts`, the followed pathways with their evaluation and proposal, the pinned indicators, the statuses of the days), and whether the user may hide it. A widget never reads the network: the screen's queries are shared with the other screens.
- **The resolution** (`resolveDashboard(ctx, layout)`): `watch_alerts` first whenever a watch rule of a pathway holds (an alert or a step back; a proposal snoozed with « Plus tard » stays quiet); the main action is `today_actions` when the user has program days done n times a day, else `next_session`, else `today_actions` for the journal alone, else `week_schedule`; then the other widgets by priority, three at most. Neither the alert nor the main action can be hidden.
- **The components** are a separate map (`components/home-widgets.tsx`, typed by widget id), reusing the existing cards (`TodayCard`, `WeekCard`, `NextDayCard`, `PathwayCard`). A new widget (goals, records) is an id, a definition and a component.
- **« Personnaliser l’accueil »** (`components/home-layout-sheet.tsx`): show or hide each other widget, move it up or down. Saved with AsyncStorage under `home-layout:v1:<user id>` (`lib/dashboard/storage.ts`). Once arranged, the limit of three no longer applies: the user's order is shown whole; a widget added later comes after the others.

## Considered options

- **A type of program** (`rehab` / `strength`) choosing the layout. Rejected: real accounts mix daily holds, loaded sessions and a journal.
- **A layout declared by the program or the pathway, stored in the database.** It would follow the user from phone to phone and could come with an imported file, but it needs a migration and an import field before anyone asked for it. The registry reads what the account holds, which covers both accounts we know; a declared layout can come on top later, as a first layer before the user's.
- **The layout in `profiles`.** Synced, but a phone-sized preference does not need the server, and the home screen must open offline.

## Consequences

- A new phone opens on the default layout until the user arranges it again.
- What the home screen shows depends on the data of the day: a widget appears when the account starts to need it (a pinned indicator, a pathway) without any setting.
