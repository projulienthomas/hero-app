---
status: proposed
---

# The countdown as an iOS Live Activity

A rest between two sets is spent away from the app: the phone goes back to the home screen, music, a message, or is locked. The countdown must stay in sight there, like the system's own timer: in the Dynamic Island and on the lock screen. [ADR-0007](0007-single-countdown-engine.md) made every countdown one engine on stored times and planned this surface on top of it. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

We decide that each countdown (the timer, the rest of the guided session) has its own Live Activity, built with Expo's `expo-widgets`, started, updated and ended by the app only (no push), with the ticking time drawn by the system from the countdown's start and end.

## Shape

- **The package**: `expo-widgets` (58.0.x with SDK 58). Its config plugin generates the widget extension target (`ExpoWidgetsTarget`) and the App Group shared with the app; no hand-written Swift. Its options in `app.config.ts`: the extension's bundle identifier `com.doncarlos.heroapp-mobile.widgets`, the App Group `group.com.doncarlos.heroapp-mobile`, push off (`enablePushNotifications: false`: no `aps-environment`, which `withoutPushEntitlement` keeps out of the app as well). The Android side of the package is not enabled.
- **The layout** (`apps/mobile/lib/timer/live-activity-layout.tsx`): one function marked `'widget'`, compiled to source that the extension runs on its own, with Expo UI's SwiftUI components (`@expo/ui/swift-ui`). Compact: a symbol and the time left; minimal: a ring that empties; expanded: the title, the state, the time left, a bar and the context line; lock screen: the same in a banner. Running, the time and the bar are `Text` / `ProgressView` with a `timerInterval` from the start to the end: the system counts, so it ticks with the app suspended or killed. Paused: the digits and the bar frozen, "En pause". Over: "Minuteur terminé" / "Repos terminé", 0:00. The brand teal (`--accent`, light and dark, as hex) tints the symbol, the digits and the bar.
- **The content** (`lib/timer/live-activity-content.ts`, pure, unit-tested): `planActivity(kind, input, now)` turns a countdown, its context line and its link into one of three plans: _show_ (props, a stale date at the end, a time to look again at the end), _finish_ (the last state, removed from the lock screen 15 s after the end like the pill's "Terminé", at once if that is past) or _end_ (no countdown). The props do not depend on the instant while it runs or is paused, so nothing is written between two changes.
- **The module** (`lib/timer/live-activity.ts`): one activity type per kind (`CountdownTimer`, `CountdownRest`), changes serialized per kind, an unchanged plan not written twice. It is called by the code that already keeps the end notification in step: `lib/timer/storage.ts` (every timer state goes through it, including the reset and the sign-out) and `lib/session/rest-notification.ts` (every rest change, the skip, the end of the session, the sign-out). The Island, the screens and the notification read the same countdown at the same moment.
- **What survives the app**: the inputs of the activities shown are kept on the device (`live-activity:v1`). At launch and each time the app comes back to the foreground, the activities left are redrawn from them, or ended: a countdown over while the app was away ends its activity at once, an activity without a kept input (from a run whose state was cleared) too.
- **Links**: a tap opens `hero-app://timer`, or `hero-app://guided-session?sessionId=…` for a rest. The URL is fixed when the activity starts; the rest of another session starts a new activity.
- **Silent when it cannot work**: on Android, in a build without the native module (Expo Go, an older build), on an iOS without Live Activities or when the user turned them off, nothing happens; an error is logged, never thrown into the countdown.

## Considered options

- **A hand-written Swift widget target or a third-party Live Activity library.** More native code to keep in step with each SDK, or a dependency outside Expo's release cycle. Rejected for `expo-widgets`, maintained with the SDK.
- **One activity for the whole session.** It would need a session-wide content model; one activity per countdown keeps the rest and the timer independent (both can run at once). A session activity can come later on the same module.
- **Push updates.** They need a server, the push entitlement and a token per activity, for a countdown the system already draws from two dates. Not needed.
- **Updating every second from the app.** The app is suspended in the background; the system's timer text is exact without it.

## Consequences

- The countdown ticks in the Dynamic Island and on the lock screen with the app suspended or killed, and the app, the Island and the end notification agree after every change.
- At zero with the app in the background, the system cannot run the app: the activity turns to "terminé" by itself (stale date) and stays until the app comes back or the system removes it; the sound and the vibration still come from the end notification.
- Ending an activity removes it from the Dynamic Island at once: the "terminé" state is seen in the Island only while the app is away, on the lock screen for 15 s otherwise.
- No buttons in the Island yet (−15 s, +15 s, Passer): a later step, with an App Intent. No Android equivalent yet.
- A user can turn Live Activities off in the system settings; the end notification remains.
- The widget extension is a second target: a signed build needs its own identifier and the App Group on both (below).

## Release notes for the owner

What a signed (TestFlight / App Store) build needs, done once, before the first build with this change:

1. **Apple Developer, Identifiers**: an App Group `group.com.doncarlos.heroapp-mobile`; a new App ID `com.doncarlos.heroapp-mobile.widgets` (the widget extension) with the App Groups capability on that group; the App Groups capability on the existing App ID `com.doncarlos.heroapp-mobile`, on the same group. Live Activities need no capability (the `NSSupportsLiveActivities` Info.plist key is set by the plugin) and no push.
2. **Provisioning**: a distribution profile for the extension's App ID, and the app's profile regenerated so it carries the App Group. EAS can create both on the next `eas build` with remote credentials: the plugin declares the extension in `extra.eas.build.experimental.ios.appExtensions` (target `ExpoWidgetsTarget`, its bundle identifier and the App Group), which EAS reads to provision it; it asks for the Apple account to do so. With local credentials, both profiles must be added to `credentials.json` by hand.
3. **Nothing in `eas.json`** changes. The extension takes the app's version and build number.
4. **To check on a device**, which a simulator cannot show: the Island and the lock screen with the app suspended then killed by the system, the switch to "terminé" at zero with the app away, a tap on the activity from the lock screen, Live Activities turned off in Settings, and that the extension is signed and accepted by App Store Connect.
5. **A free personal team** (development profile without a paid account) may not be able to sign App Groups; not verified.
