// The timer's state on the device (AsyncStorage `timer:v1`): the countdown, the duration chosen and the
// last durations used. A countdown belongs to a phone, not to the account. Cleared on sign-out. The
// screens using it at the same time (the timer screen, the exercise screen) share one copy in memory.
// Every state goes through here, so its Live Activity (ADR-0008) is kept in step from here too.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { cancelEndAlert } from "./end-alert";
import { syncLiveActivity } from "./live-activity";
import { activityUrl } from "./live-activity-content";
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
	showInLiveActivity(state);
}

function showInLiveActivity(state: TimerState) {
	syncLiveActivity(
		"timer",
		state.countdown
			? { countdown: state.countdown, detail: null, url: activityUrl("timer") }
			: null,
	);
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
	// After a relaunch: the activity left by the previous run shows this state, or ends
	showInLiveActivity(current);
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

/** At sign-out: forgets the timer, cancels its end notification and ends its Live Activity */
export async function clearTimer() {
	publish(DEFAULT_TIMER_STATE);
	cancelEndAlert("timer");
	await AsyncStorage.removeItem(KEY);
}
