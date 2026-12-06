# AGENTS.md

Guidance for coding agents (Claude Code, Cursor, Codex…) working in this repository. `CLAUDE.md` only imports this file.

## Product

Hero App is a strength training logbook that runs a user's program: it proposes each set's target, records what was lifted, and computes the next target. Read before changing the domain:

- [docs/PRODUCT.md](docs/PRODUCT.md): who it is for, principles, scope.
- [docs/FLOWS.md](docs/FLOWS.md): user flows, today and v1 target.
- [GLOSSARY.md](GLOSSARY.md): canonical terms. Use them in code, UI copy and docs; update the glossary when a term is decided.
- [docs/adr/](docs/adr/): architecture decisions. [ADR-0001](docs/adr/0001-programs-as-data.md) is the data model, [ADR-0002](docs/adr/0002-session-in-progress-on-device.md) the guided session, [ADR-0003](docs/adr/0003-journal-indicators.md) the journal and the export, [ADR-0004](docs/adr/0004-pathways.md) pathways, [ADR-0005](docs/adr/0005-local-reminders.md) the reminders, [ADR-0006](docs/adr/0006-program-archive.md) archived programs and the active program.

The app is generic: never commit a third-party program, its texts, technique names, videos or transcripts (seeds, fixtures, docs or tests). A user's program is their private data. The same goes for the journal: indicators are defined by each user; no precise protocol or medical content in code, seeds, tests or docs, only the few neutral models offered when creating an indicator. Pathways too: no pathway, stage or rule is bundled; tests and fixtures use neutral names ("Étape 1", "Indicateur A"). A user's import file stays outside the repository: only the neutral `docs/import-example.json` is committed.

## Project Structure

Monorepo (npm workspaces + Turborepo):

- **apps/mobile**: the product. Expo SDK 58 / React Native app (TypeScript, Expo Router, Uniwind + HeroUI Native, Expo UI, TanStack Query) that talks to Supabase directly: Auth, Postgres through PostgREST with RLS, and RPCs.
- **apps/web**: marketing site only (Vite + React + Tailwind): landing page, support page, static privacy policy (`public/privacy-policy/`). Deployed on Vercel (`hero-app-web`). The old PWA is unregistered by `vite-plugin-pwa` with `selfDestroying`.
- **apps/api**: legacy Express + MongoDB API used by the store build released before the Supabase migration. Do not add features; it is removed once the Supabase build has been adopted.
- **supabase/**: the database. Migrations, local config and seed.
- **scripts/**: maintenance scripts (Mongo → Supabase delta sync, movement library import, Atlas password rotation).

## Environment

A single gitignored `.env` at the repo root (see `.env.example`). `apps/mobile/.env` is a symlink to it. `apps/mobile/.env.local` (gitignored) can point the app at the local Supabase. EAS builds read `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` from the EAS environment named in `eas.json`. See README.md for details.

Local shell quirks: run npm with `NODE_ENV=development` (otherwise dev dependencies are skipped), and CocoaPods needs `LANG=en_US.UTF-8`.

## Development Commands

### Mobile (apps/mobile)

```bash
npm run start      # Expo dev server for the dev client
npm run ios        # Build and run on the iOS simulator
npm run lint       # ESLint with auto-fix
npx tsc --noEmit   # Type check
```

Native folders (`ios/`, `android/`) are generated (CNG) and gitignored: native config lives in `app.config.ts`.

### Web (apps/web)

```bash
npm run dev     # Vite dev server
npm run build   # tsc + vite build
npm run lint
```

### Database (repo root, needs Docker)

```bash
supabase start      # local stack, applies migrations + supabase/seed.sql
supabase db reset   # re-apply migrations + seed
```

Local test account: `test@hero.local` / `hero-local-test`. The movement library is not in the seed: after a reset, import it with `SUPABASE_SERVICE_ROLE_KEY=$(supabase status -o json | jq -r .SERVICE_ROLE_KEY) node scripts/import-movement-library.js` (local by default, see README).

## Database (Supabase Postgres)

- Every schema change is a new file in `supabase/migrations/`; never edit an applied migration. `20261014180000_baseline.sql` is the pre-migration snapshot and is never replayed on prod.
- After a migration, regenerate `apps/mobile/types/database.ts`.
- Model ([ADR-0001](docs/adr/0001-programs-as-data.md)): `movements` (owner null = shared library, mostly from free-exercise-db: `library_key` (`oei:` / `commons:` prefix for movements added with their illustrations), muscles, instructions, category, `image_paths` in the public `movement-images` bucket, plus a 160 px WebP list thumbnail at `thumbs/<path without extension>.webp`; `image_source` → `movement_image_sources` (license, credited in the app), `image_author`, `image_source_url`, see README "Movement library" and `scripts/movement-visuals.json`; French names and `aliases` from `scripts/movement-library-overrides.json`; `measure` reps or duration; `load_type` includes `none` for a movement done without a load; a user's own `unilateral` / `increment_kg` / `load_type` for a library movement live in `movement_settings`, applied app-side by `lib/movement-settings.ts`), `programs` (`archived_at`: an archived program is no longer offered nor expected, its history stays) → `program_days` (with a **cadence**: `cadence` free / per_day / per_week, `cadence_count`, `min_gap_hours`; a check constraint keeps the shape coherent) → `slots` → `set_prescriptions` / `slot_alternatives`, `profiles.active_program_id` (a user can own several programs; a session runs the program of its day, active or not; the active program only decides the next day of its days without a cadence. The trigger `check_active_program` keeps it one of the user's own programs not archived, and `move_active_program` moves it to the oldest program not archived when it is archived), `sessions` (→ program day, `label` kept) → `logged_exercises` (→ movement, slot) → `logged_sets` (kind, side, `completed_at`, `duration_seconds` for timed sets, and the target the app proposed: `target_weight`, `target_rep_min/max`, `target_reason`), `trophies` (by movement, + `trophy_definitions`), `feedbacks`. `default_exercise_types` is the movement list new users get.
- Journal ([ADR-0003](docs/adr/0003-journal-indicators.md)): `indicators` (owned by a user: `kind` scale / number / yes_no / choice with `min_value`, `max_value`, `unit`, `choices`; `group_name`, `cadence` daily or weekly, `lower_is_better`, `position`, `archived_at`, `pinned` for the two at most shown on the home screen; name unique per user) → `indicator_entries` (one per indicator and `entry_date`: `value_number` for scale, number and yes / no as 1 / 0, `value_text` for a choice). `entry_date` is the user's local calendar day, sent as `yyyy-MM-dd`, never derived from a UTC timestamp; a weekly indicator is noted on its week's Monday. The app upserts on `(indicator_id, entry_date)` and deletes the row to clear a value; a trigger checks the value against its indicator.
- Pathways ([ADR-0004](docs/adr/0004-pathways.md)): `pathways` (name unique per user, `baseline_from` / `baseline_to`, `position`: the first not archived is the main one, `archived_at`) → `pathway_stages` (`position`, `expected_days` only displayed, `note`; `pathway_stage_days` links the program days to do while the stage is current) → `pathway_criterion_groups` (`min_met`: "k of n") and `pathway_criteria` (`role` advance / watch, `kind` indicator / sessions / min_days / manual with typed columns kept coherent by `pathway_criteria_shape`; `stage_id` null for a watch rule of every stage; `group_id`; `confirmed_on` for a manual criterion), `pathway_transitions` (start / advance / retreat / jump / finish, `effective_on` local day, stage name kept). The current stage is the `to_stage_id` of the last transition by `effective_on`, `created_at`: there is no current stage column. Criteria are evaluated in the app, never in SQL; a proposal is never stored.
- RLS on every table: a user only sees and writes rows they own; library movements are readable by everyone.
- Sign-up: the `on_auth_user_created` trigger calls `private.setup_user` (profile, default movements, an empty program). `ensure_profile()` repairs accounts created without it.
- Writes that span several tables go through RPCs: `save_exercise` (returns new trophies; idempotent on the id the app passes), `create_program` (a program and its first day), `save_program_day` (a day's slots and alternatives) `save_slot` (a slot's settings, superset partner and set prescriptions) and `save_pathway` (a pathway, its stages, their days, groups and criteria from one document; idempotent on the ids the app generates, deletes what the document no longer has, refuses to delete the current stage). A transition, its undo and the confirmation of a manual criterion are plain writes.
- Trophies are evaluated in SQL by triggers on logged sets (working sets only); the app never computes them. Set targets are computed in the app by `apps/mobile/lib/progression/engine.ts`.
- `legacy` schema: the Mongo-era tables, not exposed to clients. `scripts/sync-mongo-delta.js` writes there, then `private.migrate_legacy()` converts them (idempotent, newest version wins). Dropped once the Supabase build ships and the final sync ran.
- Security definer helpers live in the `private` schema.

## Mobile Architecture

- `app/`: Expo Router screens; `(protected)/` requires a session, its `_layout.tsx` sets each screen's title and presentation. Routes are named after the glossary: `x/[id]` consults (a push), `x-edit/[id]` creates (`new`) or edits (a modal), lists are plural. Movements: `movements`, `movement/[id]`, `movement-edit/[id]`. A logged exercise: `logged-exercise/new` logs one in a session (a modal a swipe never closes), `logged-exercise/[id]` consults it and, with `edit=1`, edits it as a modal. A slot's settings: `slot-edit/[id]` from `program`. Also `profile` and `trophies`. Typed routes (`.expo/types/router.d.ts`, gitignored) are written by the dev server or by `npx expo customize tsconfig.json`: regenerate them after moving a route, before trusting `tsc`.
- `config/supabase.ts`: typed client. The session is stored encrypted: an AES key in SecureStore, the ciphertext in AsyncStorage. Auth requests time out after 10 s; `loadStoredSession()` reads the stored session, even expired, so an offline launch stays signed in.
- `context/supabase-provider.tsx`: auth state, Apple/Google/email sign-in.
- `lib/queries/`: every data access, as TanStack Query hooks (`queryKeys` in `client.ts`; `unwrap`, `fetchAllPages` and the `Client` type in `results.ts`). The reads and writes of the export and the import take the client as a parameter, so the same code runs in the app and in a Node script against a local database: `export-rows.ts`, `import-run.ts`, `pathway-rows.ts` (relative imports with `.ts`, no `@/` at runtime); `export.ts` and `import.ts` wrap them in hooks.
- `lib/queries/persist.ts`: the device copy of the queries the guided session needs offline (profile, session detail, programs, last performances), restored by `PersistQueryClientProvider` in `app/_layout.tsx`, cleared on sign-out. A new query the guided session reads offline must be added to `OFFLINE_QUERY_KEYS`.
- `lib/journal/`: the journal's pure logic ([ADR-0003](docs/adr/0003-journal-indicators.md)): day keys and weeks (`dates.ts`), indicators, their neutral models and form validation (`indicators.ts`), value validation per kind (`values.ts`), averages and weekly counts (`aggregates.ts`), the CSV (`csv.ts`) and the JSON export (`export.ts`, with `format` / `version` and the keys of the import file, so it reads back). The import of a journal CSV (`csv-import.ts`: parsing, the date column, the kind guessed per column, every value checked before it is written; batches of 500 upserts). Data access: `lib/queries/journal.ts` (entries are saved one by one, optimistically), `lib/queries/export.ts` (paged reads) and `lib/queries/import.ts`. Screens: the `journal` tab, `indicators`, `indicator-edit/[id]` (`new` to create), `journal-charts`, `export`, `import-journal`. The journal is not kept on the device: it needs the server.
- `lib/pathway/`: what the home screen and the day-by-day view compute, pure and unit-tested in three time zones: sessions reduced to their local day and program days with their cadence (`model.ts`, where a session's day is read in the device's time zone), what is due today, the minimum delay and the ring of the day (`cadence.ts`), active days, streaks, active days per week and adherence (`streaks.ts`). A session counts once `is_done`. `activeDays` leaves out the days of an archived program; `criteriaDays` keeps them, free, for the names and the session counts of a pathway's criteria. Data: `useSessionsRange` in `lib/queries/sessions.ts`, `usePrograms` (days with their cadence, `archived_at`), `useSetDayCadence`, `useArchiveProgram` / `useUnarchiveProgram` in `lib/queries/programs.ts`; which program is active, offered or listed first in `lib/program/rotation.ts` (`activeProgramOf`, `sessionPrograms`, `activeProgramFirst`). Screens: the home tab (`components/today-card.tsx`, `day-strip.tsx`, `weekly-bars.tsx`, `progress-ring.tsx`), `days` (month grid, `components/month-grid.tsx`), and the cadence of a day in `program.tsx` (`components/day-cadence-card.tsx`). The journal tab takes a `day` parameter to open on a day. Pathways ([ADR-0004](docs/adr/0004-pathways.md)) in the same folder: `activeDays` only keeps a program day linked to stages while one of them is current (`model.ts`); where a pathway stands and its timeline (`position.ts`); each criterion and group evaluated with its value and sentence (`criteria.ts`, sentences in `explain.ts`, with the fixed `RULES_NOTICE`); the proposal (`proposal.ts`); the document `save_pathway` takes and the editors' checks (`document.ts`); a pathway as the screens show it and the links for `activeDays` (`overview.ts`); "Plus tard" kept on the device (`snooze-storage.ts`, cleared on sign-out); the import file ([docs/IMPORT.md](docs/IMPORT.md)): its shape with French errors that carry their path (`import.ts`), the plan of the writes with every name resolved and the idempotence rules (`import-plan.ts`), and pathways and movements as the export writes them, with the same keys (`transfer.ts`). Screen `import` (Réglages → Importer un parcours); the neutral example `docs/import-example.json` is checked by the tests. Data: `lib/queries/pathways.ts` (`usePathways` reads everything in one request, `usePathwayData` adds the journal, the year's sessions and the programs). Screens: `pathways` (list), `pathway/[id]` (global view), `stage/[id]` (criteria, watch rules, history, transitions), `pathway-edit/[id]` (`new` to create) and `stage-edit/[id]`; components `pathway-summary.tsx` (home block and proposal banner), `pathway-timeline.tsx`, `criterion-row.tsx`, `criterion-form.tsx`, `transition-sheet.tsx`, `day-field.tsx`.
- `lib/reminders/`: local reminders ([ADR-0005](docs/adr/0005-local-reminders.md)), no push. `plan.ts` (pure, unit-tested in `reminders.test.ts`) turns the settings, the program days expected now, the sessions and the journal into the reminders of the next 7 days (sessions due at the chosen time, the journal when it is not complete; 40 at most for the iOS limit of 64); `schedule.ts` replaces the scheduled `reminder:*` notifications with that plan; `storage.ts` keeps the settings on the device (`reminders:v1`, off by default, cleared on sign-out). `components/reminder-sync.tsx`, mounted in the signed-in layout, plans again whenever its queries (the home screen's) or the settings change, when the app comes back and at midnight, and opens the home screen or the journal on a tap. Hooks: `lib/queries/reminders.ts`. Screen: `reminders` (Réglages → Rappels), the only place the system permission is asked. `lib/notifications.ts` holds what the end of rest and the reminders share: the foreground handler (nothing shown), the permission, whether the native module is in the build.
- `lib/session/use-start-session.ts`: starts a session from a program day (body weight from the last session) and opens it; used by the new session button and the home screen.
- `lib/share-file.ts`: writes a text file to the cache (`expo-file-system`) and opens the share sheet on it (`expo-sharing`).
- `lib/pick-text-file.ts`: opens the system's file picker (`expo-document-picker`) and reads the file as text (`expo-file-system`); a build without the native module reports it, and both import screens also take pasted text.
- `lib/session/`: the guided session ([ADR-0002](docs/adr/0002-session-in-progress-on-device.md)): set queue (supersets, sides), rest timer from stored times, device draft and its storage, end-of-rest notification, and `useGuidedSession`. Screen: `app/(protected)/guided-session.tsx`.
- `lib/color-scheme-preference.ts`, `lib/theme.ts`: light/dark/auto preference (`Uniwind.setTheme`), theme colors for non-className props (`useThemeColors`) and the navigation theme.
- Shared screens and forms: `components/screen.tsx` (a screen's background, safe area, scroll, keyboard, maximum width, and its loading and error states); `components/sheet.tsx` (the app's bottom sheet, the native one of Expo UI driven by `isOpen`); edit forms with `components/form-screen.tsx` (fields under a header, scrolled to the first problem on save), `form-header.tsx` ("Enregistrer" in the header, "Annuler" for a creation), `form-guard.ts` (asks before leaving unsaved changes), `form-error.tsx` (the problem shown under its field) and `lib/form.ts` (problems tied to their field, numbers typed in a field, whether a form changed; unit-tested).
- Styling: Uniwind (Tailwind v4) with HeroUI Native's semantic tokens (`background`, `foreground`, `surface`, `default`, `muted`, `accent` = brand teal, `danger`, `border`…), set in `global.css`. Never hardcode a color a token covers.
- Components: HeroUI Native (`heroui-native`) for buttons, fields and labels; Expo UI (`@expo/ui`) for native controls: bottom sheets, pickers, date pickers, switches (drop-ins from `@expo/ui/community/*`). `components/ui/` only keeps the react-hook-form bridge (`form.tsx`), `Text` and typography.

## Code Conventions (mobile and web)

- Files in kebab-case (`component-name.tsx`); `@/` absolute imports; named exports preferred.
- Components take a typed `props` object and read `props.x`; do not destructure props.
- No `useCallback` / `useMemo`: simplicity over micro-optimisation.
- Component order: hooks and stores → `useState` → `useRef` → functions → `useEffect` → JSX. Only list values that change in an effect's dependency array.
- Compose class names with `cn(...)`; dates with `date-fns`; validation with `zod`.
- Call promises directly (`updateLifts(map)`), no `void` prefix.

## Testing

CI (`.github/workflows/ci.yml`) runs on every pull request: mobile typecheck, lint and unit tests (in three time zones), and every migration plus the seed applied to a fresh Postgres. Vercel builds the web app and the legacy API.

- Movement library: `node scripts/audit-movement-library.js` (local) or `scripts/audit-movement-library-prod.sh` checks every library row against Storage (images and thumbnails served, decoded, right size; source page, and author when the license requires it; clean keys, names, aliases) and exits 1 on a problem. CI checks the French overrides and `scripts/movement-visuals.json` against the pinned sources (`import-movement-library.js --check-overrides`).
- Mongo → Supabase sync: `node --test scripts/sync-mongo-delta.test.js` (local Supabase + throwaway Mongo, see README).
- Legacy API: Jest in `apps/api/test/`.
- Mobile: `npm test` in `apps/mobile` runs the unit tests of the progression engine, the guided session modules, the journal, what is due today with the streaks and the pathways (`lib/pathway`), the reminders plan (`lib/reminders`), and both imports (`lib/pathway/import.test.ts`, `lib/journal/csv-import.test.ts`) (Node test runner; pure modules import each other with `.ts` extensions and no `@/` alias). Screens: verify on the iOS simulator against the local Supabase.

## Release

- `eas build --profile production` builds against the EAS `production` environment. The build number is managed remotely (`appVersionSource: remote`, `autoIncrement`). `eas submit` targets App Store Connect app `6751747764`.
- Bump `version` in `app.config.ts` for each store release.
