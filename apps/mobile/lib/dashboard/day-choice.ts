// What the user answered on « Aujourd’hui », kept on the device for each account: the day they stopped at
// and the gap they were already asked about. Nothing here is a fact about their sessions: neither the
// journal nor the program reads it.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { isDayKey } from "@/lib/journal/dates";
import type { DayKey } from "@/lib/pathway/model";

export type DayChoice = {
	/** « M’arrêter là pour aujourd’hui »: the day it was said */
	stoppedOn: DayKey | null;
	/** The last day with a trace of the gap already asked about (TraceGap.lastDay) */
	gapSeen: DayKey | null;
};

export const NO_CHOICE: DayChoice = { stoppedOn: null, gapSeen: null };

const keyOf = (userId: string) => `home-day:v1:${userId}`;
const dayOrNull = (value: unknown) =>
	typeof value === "string" && isDayKey(value) ? value : null;

export async function loadDayChoice(userId: string): Promise<DayChoice> {
	try {
		const raw = await AsyncStorage.getItem(keyOf(userId));
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		if (!parsed || typeof parsed !== "object") return NO_CHOICE;
		const { stoppedOn, gapSeen } = parsed as Record<string, unknown>;
		return { stoppedOn: dayOrNull(stoppedOn), gapSeen: dayOrNull(gapSeen) };
	} catch (error) {
		console.warn("Day choice:", error);
		return NO_CHOICE;
	}
}

export async function saveDayChoice(userId: string, choice: DayChoice) {
	await AsyncStorage.setItem(keyOf(userId), JSON.stringify(choice));
}
