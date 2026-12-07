---
status: accepted
---

# Account deletion from the app

The App Store requires an app that creates accounts to let the user delete theirs from inside the app (guideline 5.1.1(v)), and the privacy policy promises the right to deletion. Until now the only way was to write to us. Terms follow [GLOSSARY.md](../GLOSSARY.md).

We decide that the user deletes their account themselves, from Réglages → Profil, and that the deletion is immediate, complete and irreversible: one database transaction removes the account and every row it owns. No grace period, no soft delete, no anonymized copy.

## What is deleted

`public.delete_account()` (migration `20261209100000_delete_account.sql`) takes no parameter and only ever deletes `auth.uid()`. It is security invoker, like the other RPCs, and calls `private.delete_account()`, the security definer part. In one transaction:

- `auth.users`: the account, and with it (Supabase's own cascades) its identities (email, Apple, Google), sessions, refresh tokens, MFA factors and one-time tokens. The email can sign up again and starts clean.
- `public.profiles`, whose foreign keys cascade to every table of the user: programs → program days → slots → set prescriptions and alternatives; sessions → logged exercises → logged sets; the user's own movements and their `movement_settings` on library movements; trophies; indicators → entries; pathways → stages, stage days, criterion groups, criteria, transitions; feedbacks; the Mongo-era rows of the `legacy` schema (exercise types, sessions, exercise users and sets, programs, program exercises and their alternatives).
- `legacy.movement_map`: it has no foreign key, so the rows pointing at the user's movements or legacy exercise types are deleted first.
- **Feedbacks are deleted, not anonymized**: their foreign key already cascades from the profile, and a feedback's text can identify its author.

The trophy triggers are deferred for the transaction (`hero.defer_trophies`, as `private.migrate_legacy` does): re-evaluating the trophies of rows being deleted is useless. The other triggers let the cascades through: `check_active_program` accepts the active program set to null, `move_active_program` only fires on archiving, `check_pathway_transition` accepts a transition losing its stage, and refusing to delete the current stage is a rule of `save_pathway`, not a trigger. Before returning, the function checks every `owner_id` / `user_id` column of the `public` and `legacy` schemas: a row left for the user rolls the whole deletion back, so a future table without a cascade cannot leave data behind silently (its foreign key would block the deletion anyway).

Calling it again once the account is gone does nothing (a retry after a lost answer succeeds). An anonymous call is refused (`anon` has no execute right; a token without a user gets `42501`). `supabase/tests/delete_account.sql` checks all of this on two throwaway users, rolled back.

## What is not deleted

- **Shared library movements** (owner null) and every other user's rows.
- **Storage**: nothing to delete. Users upload nothing; the only bucket, `movement-images`, is the library's, written by scripts.
- **Supabase's auth audit log** (`auth.audit_log_entries`): the sign-up, sign-in and token events keep the user's id and email in their payload. It is Supabase's own log, kept for its retention period, the same as when an account is deleted from the dashboard. Not touched by the app.
- **Database backups**: the deleted rows stay in Supabase's backups until they expire.
- **Exports the user saved or sent elsewhere**: they are theirs.

## In the app

- Réglages → Profil, last block: « Supprimer mon compte » (destructive style). An alert says what goes and that it cannot be undone, and suggests exporting first; « Continuer » shows a field: « Pour confirmer, tape SUPPRIMER » (any case), which arms « Supprimer définitivement ». Two deliberate steps; « Annuler » at each.
- `deleteAccount()` in `context/supabase-provider.tsx` calls the RPC. On an error (no connection, server error), a French message says that nothing was deleted; the user stays signed in and can try again. On success it signs out of the device (supabase-js ignores the server's 404 for the session that no longer exists), then, whatever the sign-out did, removes the stored session itself and clears the device as any sign-out does (`clearDeviceData`, through `lib/account/leave-device.ts`, where a failing step never stops the next): query cache in memory and on the device, guided session drafts, pathway snoozes, the rest notification and its Live Activity, the timer with its end notification and Live Activity, reminders and their settings, and the export files left in the cache folder (`clearExportFiles` in `lib/share-file.ts`). The welcome screen is shown. While the deletion runs, the profile's header neither closes nor saves.

## Sign in with Apple: token revocation

Apple asks apps that offer Sign in with Apple to revoke the user's tokens when the account is deleted (`POST https://appleid.apple.com/auth/revoke`). Here, Sign in with Apple is native: `expo-apple-authentication` returns an identity token, passed to Supabase with `signInWithIdToken`. No Apple refresh or access token is ever obtained or stored: Supabase only verifies the identity token.

Revoking needs `client_id`, a `client_secret` and a token. The `client_secret` is a JWT signed with the team's Sign in with Apple private key (`.p8`); the token would be a refresh token obtained by exchanging the `authorizationCode` that the native sign-in also returns, an exchange that needs the same `client_secret`. That key cannot ship in the app. **Revocation is therefore not possible without a server holding the key**, and the app does not attempt a partial one.

What the app does instead: for an account with an Apple identity, the deletion alert says where the user can remove the app's access to their Apple ID (Réglages de l’iPhone → ton nom → Connexion et sécurité → Se connecter avec Apple), and the privacy policy says the same. The Supabase account and its Apple identity are deleted either way: signing in with the same Apple ID afterwards creates a new, empty account.

To do it fully later: a Supabase Edge Function holding the `.p8` key, the key id, the team id and the services id as secrets. The app asks for a fresh Apple sign-in at deletion time, sends the `authorizationCode` to the function, which exchanges it for a refresh token, revokes it, and then deletes the account (or lets the app call `delete_account`).

## Considered options

- **Deleting through the Supabase Admin API from an Edge Function.** Needs the service role key on a server and a function to deploy and maintain, for what one SQL function does in one transaction. Kept for when Apple revocation is added.
- **A grace period (soft delete, deleted after 30 days).** Needs a scheduled job and a state every query must respect; the export already lets the user keep a copy. Not now.
- **Anonymizing feedbacks.** Their text can identify the user and their foreign key already cascades: deleted.
- **A confirmation by password.** Accounts created with Apple or Google have none; typing a word works for every account.

## Release notes for the owner

- Apply `20261209100000_delete_account.sql` to production. It only creates two functions and their grants; the function owner must be able to delete from `auth.users` (true for the `postgres` role on Supabase, which runs migrations). No data changes, no other step.
- App Review: mention in the review notes that the account is deleted from Réglages → Profil → Supprimer mon compte. Sign in with Apple token revocation is not done (above): App Review may ask for it.
