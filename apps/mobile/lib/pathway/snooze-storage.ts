// "Plus tard" on a stage's alert or step back: the day until which it is silenced, per stage, kept
// on the device (a proposal is never stored on the server). Cleared on sign-out.
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { DayKey } from "./model";

const KEY = "pathway-snooze:v1";

/** Stage id → the day the proposal shows again */
export type Snoozes = Record<string, DayKey>;

export async function loadSnoozes(): Promise<Snoozes> {
	try {
		const raw = await AsyncStorage.getItem(KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : {};
		if (!parsed || typeof parsed !== "object") return {};
		return Object.fromEntries(
			Object.entries(parsed).filter(
				(entry): entry is [string, string] => typeof entry[1] === "string",
			),
		);
	} catch (error) {
		console.warn("Pathway snoozes:", error);
		return {};
	}
}

export async function snoozeStage(stageId: string, until: DayKey | null) {
	const snoozes = await loadSnoozes();
	if (until === null) delete snoozes[stageId];
	else snoozes[stageId] = until;
	await AsyncStorage.setItem(KEY, JSON.stringify(snoozes));
}

export async function clearSnoozes() {
	await AsyncStorage.removeItem(KEY);
}
