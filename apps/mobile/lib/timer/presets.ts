// Durations of the timer screen: the preset chips, the last durations used, the bounds of the picker,
// and the state kept on the device (lib/timer/storage.ts). Pure, unit-tested with `npm test`.
import { parseCountdown, type Countdown } from "./countdown.ts";

/** Preset chips: 0:30, 1:00, 1:30, 2:00, 3:00, 5:00 */
export const PRESET_SECONDS = [30, 60, 90, 120, 180, 300] as const;

export const MIN_SECONDS = 5;
/** The picker goes up to 59 min 59 s */
export const MAX_MINUTES = 59;
export const MAX_SECONDS = MAX_MINUTES * 60 + 59;
export const DEFAULT_SECONDS = 90;
/** Last durations used kept on the device */
export const RECENT_LIMIT = 3;

/** A whole number of seconds within the bounds; anything unusable gives the default */
export function clampDuration(seconds: number): number {
	if (!Number.isFinite(seconds)) return DEFAULT_SECONDS;
	return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(seconds)));
}

/** The duration just started goes first, without duplicates, at most RECENT_LIMIT */
export function rememberDuration(recent: number[], seconds: number): number[] {
	const duration = clampDuration(seconds);
	return [duration, ...recent.filter((s) => s !== duration)].slice(
		0,
		RECENT_LIMIT,
	);
}

/** Last durations used that are not already a preset chip */
export function recentChips(recent: number[]): number[] {
	return recent.filter(
		(seconds) => !(PRESET_SECONDS as readonly number[]).includes(seconds),
	);
}

/** Minutes and seconds for the picker */
export function splitDuration(seconds: number): {
	minutes: number;
	seconds: number;
} {
	const total = Math.max(0, Math.min(MAX_SECONDS, Math.round(seconds)));
	return { minutes: Math.floor(total / 60), seconds: total % 60 };
}

export function joinDuration(minutes: number, seconds: number): number {
	return (
		Math.max(0, Math.round(minutes)) * 60 + Math.max(0, Math.round(seconds))
	);
}

/** What the timer screen keeps on the device */
export type TimerState = {
	/** Null when the timer is not started (or was reset) */
	countdown: Countdown | null;
	/** Duration chosen for the next start */
	durationSeconds: number;
	recent: number[];
};

export const DEFAULT_TIMER_STATE: TimerState = {
	countdown: null,
	durationSeconds: DEFAULT_SECONDS,
	recent: [],
};

/** State read back from the device; anything unknown falls back to the defaults */
export function parseTimerState(value: unknown): TimerState {
	if (!value || typeof value !== "object") return DEFAULT_TIMER_STATE;
	const raw = value as Record<string, unknown>;
	const recent = Array.isArray(raw.recent)
		? raw.recent
				.filter((s): s is number => typeof s === "number" && Number.isFinite(s))
				.map(clampDuration)
				.slice(0, RECENT_LIMIT)
		: [];
	return {
		countdown: parseCountdown(raw.countdown),
		durationSeconds:
			typeof raw.durationSeconds === "number"
				? clampDuration(raw.durationSeconds)
				: DEFAULT_SECONDS,
		recent,
	};
}
