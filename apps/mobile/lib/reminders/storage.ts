// The reminder settings, kept on the device: a reminder belongs to a phone, not to the account.
// Cleared on sign-out.
import AsyncStorage from "@react-native-async-storage/async-storage";

import {
	DEFAULT_REMINDER_SETTINGS,
	parseReminderSettings,
	type ReminderSettings,
} from "./plan";

const KEY = "reminders:v1";

export async function loadReminderSettings(): Promise<ReminderSettings> {
	try {
		const raw = await AsyncStorage.getItem(KEY);
		return raw
			? parseReminderSettings(JSON.parse(raw))
			: DEFAULT_REMINDER_SETTINGS;
	} catch (error) {
		console.warn("Reminder settings:", error);
		return DEFAULT_REMINDER_SETTINGS;
	}
}

export async function saveReminderSettings(settings: ReminderSettings) {
	await AsyncStorage.setItem(KEY, JSON.stringify(settings));
}

export async function clearReminderSettings() {
	await AsyncStorage.removeItem(KEY);
}
