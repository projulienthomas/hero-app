---
status: proposed
---

# One countdown engine, and the surfaces that show it

The app counts down in two places: the rest between two sets of a guided session, and the timer (Réglages → Minuteur, and the rest shown on the exercise screen). The rest was already built on stored times ([ADR-0002](0002-session-in-progress-on-device.md)); the timer was a third-party circle that counted ticks in memory, so it stopped in the background, was lost when the app was killed, and never notified its end. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide that every countdown in the app is one pure engine on stored times, kept on the device, with its end notified by a local notification, and that later system surfaces (Live Activity on iOS, a chronometer notification on Android) read the same state.

## Shape

- **The engine** (`apps/mobile/lib/timer/countdown.ts`). A countdown is `{ startedAt, durationSeconds, pausedAt }` in epoch milliseconds. `start`, `pause`, `resume` (moves `startedAt` forward by the pause), `adjust` (never ends before now, or before the pause), `endsAt` (null while paused), `remainingSeconds` (rounded up), `phase` (`running`, `ready` for the last 10 seconds, `paused`, `done`) and `format`. The elapsed time is bounded between 0 and the duration, so a clock set back or forward never gives a negative or inflated time left. Unit-tested in three time zones.
- **The rest is a thin layer** (`lib/session/rest.ts`) with its previous API. A rest is never paused, so the guided session draft keeps `{ startedAt, durationSeconds }` and its version does not change.
- **Durations** (`lib/timer/presets.ts`): the preset chips (0:30 to 5:00), the last three durations used, the bounds of the picker (5 s to 59:59) and the state read back from the device, checked field by field.
- **On the device** (`lib/timer/storage.ts`, AsyncStorage `timer:v1`): the countdown, the duration chosen and the last durations. One copy in memory is shared by the screens that show the timer. A countdown belongs to a phone: it is cleared on sign-out, like the drafts and the reminder settings.
- **The hook** (`lib/timer/use-countdown.ts`): a tick every 250 ms while running, the clock read again when the app comes back to the foreground, and the end notification replaced whenever the countdown changes.
- **The end** (`lib/timer/end-alert.ts`): one local notification per countdown with a fixed id, `rest-timer` for the rest and `timer` for the timer, replaced on every change and cancelled when the countdown is paused, reset or skipped. In the foreground the notification is not shown ([ADR-0005](0005-local-reminders.md)); the screen plays the sound and haptics once per phase change. A countdown that ended while the app was away does not ring again when it comes back.
- **Screens**: the timer screen (ring and digits, chips, a minutes / seconds picker, Démarrer / Pause / Reprendre / Réinitialiser, ±15 s, Relancer once over, the screen kept on while running), the rest on the exercise screen (`components/timer-compact.tsx`, the same countdown started with the slot's rest), and the rest panel of the guided session.

## Considered options

- **Keep the third-party circle and persist its state.** Its time comes from ticks, not from the clock: it would still be wrong after a background. Rejected; the dependency is no longer used.
- **A separate engine for the timer.** Two ways to compute the time left, two sets of tests, and two shapes for the system surfaces to read. Rejected.
- **Pausing the rest of the guided session.** It would change the draft's shape and version for little use: a rest can already be shortened, lengthened or skipped. Not now.

## Consequences

- The time left is right after a background or a relaunch; the end is notified with the app closed, as long as notifications are allowed.
- In silent mode, the notification vibrates but does not ring; the foreground sound mixes with music without stopping it.
- On Android, date triggers are not exact alarms: the end can come a few seconds late, like the reminders.
- The rest of the exercise screen and the timer screen are one countdown: starting one shows it on the other.
- The next steps read this state without changing it: a Live Activity on iOS (Dynamic Island and lock screen) and a chronometer notification on Android, keyed on `endsAt`. This ADR is accepted with them.
