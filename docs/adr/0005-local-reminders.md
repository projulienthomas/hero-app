---
status: accepted
---

# Reminders are local notifications, planned again by the app day by day

A user who follows a program day with a cadence, or who keeps a journal, wants a nudge at a time of their choosing: the sessions due today, and the journal in the evening. A reminder must not fire on a day where nothing is due, nor once everything is done; it says nothing it cannot know. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide that reminders are local notifications scheduled by the app, one per kind and day for the next seven days, computed from what the app knows and scheduled again whenever that changes.

## Shape

- **A pure plan** (`apps/mobile/lib/reminders/plan.ts`). `planReminders(settings, state, now)` takes the settings, the program days expected now with their cadence (`activeDays`), the sessions, the indicators and their entries, and returns the reminders to schedule: `{ id, kind, day, at, title, body, url }`. For each of the next 7 days, the sessions reminder lists what `dueToday` finds due at the chosen time; a day waiting for its minimum delay at that time moves it to when the delay ends, the same day and before 22:00. The journal reminder fires when the journal of that day is not complete. A time already passed, or less than a minute away, is left out. At most 40 reminders, so the iOS limit of 64 pending local notifications is never reached.
- **A weekly day is reminded on its turns**, not every day: its sessions are spread evenly over the week (2 a week: Monday and Thursday; 3: Monday, Wednesday, Friday), and the reminder comes from a turn until that session is done. A week on pace stays silent.
- **A thin layer** (`schedule.ts`) cancels the scheduled notifications whose id starts with `reminder:` and schedules the plan with date triggers (Android channel "Rappels"). An unchanged plan is left as it is. The end-of-rest notification has its own id and is never touched.
- **Planned again** by `components/reminder-sync.tsx`, mounted in the signed-in layout. It reads the home screen's queries, so a session done, a journal value, a stage, a cadence or a setting changed refetch them and the plan follows; also when the app comes back to the foreground and at midnight. Without every piece of data (offline), the scheduled reminders stay.
- **Settings on the device** (`storage.ts`, AsyncStorage key `reminders:v1`): each reminder on or off with its time. A reminder belongs to a phone, not to the account. Both are off by default. The system permission is only asked when the user turns a reminder on; a refusal shows how to allow it in the system settings.
- **Words**: the names of the user's program days and nothing else ("« Jour A » : 1 sur 2 aujourd'hui.", "Quelques instants pour noter ta journée."). No streak, no reproach. A tap opens the home screen (sessions) or the journal.

## Considered options

- **A daily repeating notification.** One notification per kind, scheduled once, but it cannot skip a day where everything is done or nothing is due. Rejected: it would remind what is already done.
- **Push notifications from the server** (a cron in Supabase computing who is due). Always up to date, even when the app is not opened, but it needs push tokens, a server job that evaluates cadences and the journal in each user's time zone, and the push entitlement the app removed. Rejected for now: local notifications need nothing on the server.
- **A background task** that plans again without opening the app. iOS gives no guarantee of when it runs; the plan on each opening is enough while seven days are planned ahead.

## Consequences

- Without opening the app for seven days, the reminders stop on their own. This is wanted: a user who stopped using the app is not reminded forever.
- Only what is known when the plan is made counts: a session done on another phone is seen once this phone opens the app.
- A reminder is scheduled at an instant. After a change of time zone, it fires at the old local time until the app is opened again, which plans it in the new zone.
- On Android, date triggers are not exact alarms: a reminder can come a few minutes late, like the end of rest ([ADR-0002](0002-session-in-progress-on-device.md)).
- A build without `expo-notifications` (none is in use, the end of rest needs it) shows that an update is needed instead of the settings.
- Signing out cancels every reminder and forgets the settings, like the end of rest and the "Plus tard" of pathways.
