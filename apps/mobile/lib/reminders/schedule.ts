// Applies a plan of reminders (plan.ts) with expo-notifications: the scheduled reminders are cancelled,
// then the plan is scheduled. Only ids starting with "reminder:" are touched, so the end of rest stays.
// Nothing is asked here: without the permission, nothing is scheduled.
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import {
	notificationPermission,
	notificationsAvailable,
} from "@/lib/notifications";

import {
	planSignature,
	REMINDER_ID_PREFIX,
	type PlannedReminder,
} from "./plan";

const CHANNEL_ID = "reminders";

let channelReady = false;

// Android shows a notification only through a channel; its name is what the system settings list
async function ensureChannel() {
	if (Platform.OS !== "android" || channelReady) return;
	await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
		name: "Rappels",
		importance: Notifications.AndroidImportance.DEFAULT,
	});
	channelReady = true;
}

async function cancelScheduled() {
	const scheduled = await Notifications.getAllScheduledNotificationsAsync();
	await Promise.all(
		scheduled
			.filter((request) => request.identifier.startsWith(REMINDER_ID_PREFIX))
			.map((request) =>
				Notifications.cancelScheduledNotificationAsync(request.identifier),
			),
	);
}

// What was last scheduled in this run of the app, so an unchanged plan is left as it is
let applied: string | null = null;
// One change after the other: only the latest plan survives
let queue: Promise<void> = Promise.resolve();

/** Replaces the scheduled reminders with this plan (an empty plan cancels them all) */
export function applyReminders(plan: PlannedReminder[]): Promise<void> {
	queue = queue
		.then(async () => {
			if (!notificationsAvailable()) return;
			const granted = (await notificationPermission()) === "granted";
			const wanted = granted ? plan : [];
			const signature = planSignature(wanted);
			if (signature === applied) return;
			await cancelScheduled();
			applied = "";
			if (wanted.length > 0) await ensureChannel();
			for (const reminder of wanted) {
				// The plan leaves out what is past; time may have moved since it was made
				if (reminder.at <= Date.now() + 1000) continue;
				await Notifications.scheduleNotificationAsync({
					identifier: reminder.id,
					content: {
						title: reminder.title,
						body: reminder.body,
						data: { url: reminder.url },
						sound: true,
					},
					trigger: {
						type: Notifications.SchedulableTriggerInputTypes.DATE,
						date: new Date(reminder.at),
						channelId: CHANNEL_ID,
					},
				});
			}
			applied = signature;
		})
		.catch((error) => {
			applied = null;
			console.warn("Reminders:", error);
		});
	return queue;
}

/** On sign-out: no reminder for an account that is gone */
export function cancelReminders(): Promise<void> {
	return applyReminders([]);
}

/** The screen a tapped reminder opens, or null for another notification (the end of rest) */
export function reminderUrl(
	response: Notifications.NotificationResponse,
): "/" | "/journal" | null {
	if (
		!response.notification.request.identifier.startsWith(REMINDER_ID_PREFIX)
	) {
		return null;
	}
	const url = response.notification.request.content.data?.url;
	return url === "/" || url === "/journal" ? url : null;
}
