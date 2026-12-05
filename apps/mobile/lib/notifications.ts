// Local notifications, shared by the end of rest (lib/session/rest-notification.ts) and the reminders
// (lib/reminders/). No push: nothing leaves the device. In the foreground nothing is shown: the screens
// already show the state, and the guided session plays its own sound.
import { requireOptionalNativeModule } from "expo";
import * as Notifications from "expo-notifications";
import { Linking } from "react-native";

/** False in a build made without expo-notifications: the screens say an update is needed */
export function notificationsAvailable(): boolean {
	return requireOptionalNativeModule("ExpoNotificationScheduler") !== null;
}

if (notificationsAvailable()) {
	Notifications.setNotificationHandler({
		handleNotification: async () => ({
			shouldShowBanner: false,
			shouldShowList: false,
			shouldPlaySound: false,
			shouldSetBadge: false,
		}),
	});
}

export type PermissionState = "granted" | "undetermined" | "denied";

/** Where the system permission stands, without asking */
export async function notificationPermission(): Promise<PermissionState> {
	if (!notificationsAvailable()) return "denied";
	const current = await Notifications.getPermissionsAsync();
	if (
		current.granted ||
		current.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
	) {
		return "granted";
	}
	return current.canAskAgain ? "undetermined" : "denied";
}

/** Asks the system once more if it still can; true once notifications are allowed */
export async function requestNotificationPermission(): Promise<boolean> {
	if (!notificationsAvailable()) return false;
	const state = await notificationPermission();
	if (state === "granted") return true;
	if (state === "denied") return false;
	const asked = await Notifications.requestPermissionsAsync();
	return asked.granted;
}

let pending: Promise<boolean> | null = null;

/**
 * For the end of rest: asked the first time a rest starts, then read again each time (a permission
 * given later, from the reminders or the system settings, is seen). One request at a time.
 */
export function ensurePermission(): Promise<boolean> {
	pending ??= requestNotificationPermission().finally(() => {
		pending = null;
	});
	return pending;
}

/** The app's page in the system settings, where a refused permission can be given */
export function openNotificationSettings() {
	return Linking.openSettings();
}
