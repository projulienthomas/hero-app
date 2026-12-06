// The timer's state on the device (AsyncStorage `timer:v1`): the countdown, the duration chosen and the
// last durations used. A countdown belongs to a phone, not to the account. Cleared on sign-out. The
// screens using it at the same time (the timer screen, the exercise screen) share one copy in memory.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { cancelEndAlert } from "./end-alert";
import {
	DEFAULT_TIMER_STATE,
	parseTimerState,
	type TimerState,
} from "./presets";

const KEY = "timer:v1";

let current: TimerState | null = null;
const listeners = new Set<(state: TimerState) => void>();

function publish(state: TimerState) {
	current = state;
	for (const listener of listeners) listener(state);
}

/** The state in memory, or read from the device the first time */
export async function loadTimerState(): Promise<TimerState> {
	if (current) return current;
	try {
		const raw = await AsyncStorage.getItem(KEY);
		current ??= raw ? parseTimerState(JSON.parse(raw)) : DEFAULT_TIMER_STATE;
	} catch (error) {
		console.warn("Timer:", error);
		current ??= DEFAULT_TIMER_STATE;
	}
	return current;
}

export function saveTimerState(state: TimerState) {
	publish(state);
	AsyncStorage.setItem(KEY, JSON.stringify(state)).catch((error) =>
		console.warn("Timer:", error),
	);
}

/** The state in memory, null until it is read from the device */
export function peekTimerState(): TimerState | null {
	return current;
}

/** Called with every new state; returns the unsubscribe function */
export function subscribeTimerState(listener: (state: TimerState) => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** At sign-out: forgets the timer and cancels its end notification */
export async function clearTimer() {
	publish(DEFAULT_TIMER_STATE);
	cancelEndAlert("timer");
	await AsyncStorage.removeItem(KEY);
}
