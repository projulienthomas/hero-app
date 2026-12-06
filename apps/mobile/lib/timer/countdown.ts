// The one countdown engine (ADR-0007): a countdown is when it started, how long it lasts and, while
// paused, when it was paused. The time left is recomputed from the clock, so it survives the app going
// to the background or being killed. The rest of the guided session (lib/session/rest.ts) and the timer
// screen both use it. Pure functions, unit-tested with `npm test`.

export type Countdown = {
	/** Epoch milliseconds; moved forward by the time spent paused */
	startedAt: number;
	durationSeconds: number;
	/** Epoch milliseconds, null while running */
	pausedAt: number | null;
};

export type CountdownPhase = "running" | "ready" | "paused" | "done";

/** Last seconds of a countdown: time to get ready */
export const READY_SECONDS = 10;

export function start(durationSeconds: number, now: number): Countdown {
	return {
		startedAt: now,
		durationSeconds: Math.max(0, Math.round(durationSeconds)),
		pausedAt: null,
	};
}

/** The instant the clock is read at: frozen while paused */
function readAt(countdown: Countdown, now: number): number {
	return countdown.pausedAt ?? now;
}

/**
 * Milliseconds elapsed, between 0 and the duration. A clock set back before the start counts as no time
 * elapsed, a clock set forward past the end as a finished countdown.
 */
export function elapsedMs(countdown: Countdown, now: number): number {
	return Math.min(
		countdown.durationSeconds * 1000,
		Math.max(0, readAt(countdown, now) - countdown.startedAt),
	);
}

/** When it ends if it keeps running; null while paused */
export function endsAt(countdown: Countdown): number | null {
	if (countdown.pausedAt !== null) return null;
	return countdown.startedAt + countdown.durationSeconds * 1000;
}

/** Whole seconds left, rounded up so 0 only shows once it is over */
export function remainingSeconds(countdown: Countdown, now: number): number {
	return Math.ceil(
		(countdown.durationSeconds * 1000 - elapsedMs(countdown, now)) / 1000,
	);
}

/** Share of the duration left, from 1 at the start to 0 at the end */
export function remainingShare(countdown: Countdown, now: number): number {
	if (countdown.durationSeconds === 0) return 0;
	return 1 - elapsedMs(countdown, now) / (countdown.durationSeconds * 1000);
}

export function phase(countdown: Countdown, now: number): CountdownPhase {
	const left = remainingSeconds(countdown, now);
	if (left === 0) return "done";
	if (countdown.pausedAt !== null) return "paused";
	return left <= READY_SECONDS ? "ready" : "running";
}

/** Freezes the time left; nothing to pause once it is over */
export function pause(countdown: Countdown, now: number): Countdown {
	if (countdown.pausedAt !== null || remainingSeconds(countdown, now) === 0) {
		return countdown;
	}
	return { ...countdown, pausedAt: Math.max(now, countdown.startedAt) };
}

/** Starts again with the time left when it was paused */
export function resume(countdown: Countdown, now: number): Countdown {
	if (countdown.pausedAt === null) return countdown;
	const pausedFor = Math.max(0, now - countdown.pausedAt);
	return {
		startedAt: countdown.startedAt + pausedFor,
		durationSeconds: countdown.durationSeconds,
		pausedAt: null,
	};
}

/** Adds or removes time; never ends before now (or before the pause) */
export function adjust(
	countdown: Countdown,
	deltaSeconds: number,
	now: number,
): Countdown {
	const elapsedSeconds = Math.max(
		0,
		(readAt(countdown, now) - countdown.startedAt) / 1000,
	);
	const durationSeconds = Math.max(
		Math.ceil(elapsedSeconds),
		countdown.durationSeconds + deltaSeconds,
	);
	return { ...countdown, durationSeconds };
}

/** Seconds from now until the end, for scheduling the notification; null when paused or over */
export function secondsUntilEnd(
	countdown: Countdown,
	now: number,
): number | null {
	const end = endsAt(countdown);
	if (end === null) return null;
	const left = (end - now) / 1000;
	return left > 0 ? left : null;
}

/** 90 → "1:30", 3725 → "1:02:05" */
export function format(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	const ss = rest.toString().padStart(2, "0");
	if (hours > 0) {
		return `${hours}:${minutes.toString().padStart(2, "0")}:${ss}`;
	}
	return `${minutes}:${ss}`;
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

/** A countdown read back from the device, or null when it is not one */
export function parseCountdown(value: unknown): Countdown | null {
	if (!value || typeof value !== "object") return null;
	const raw = value as Record<string, unknown>;
	if (!isFiniteNumber(raw.startedAt) || !isFiniteNumber(raw.durationSeconds)) {
		return null;
	}
	if (raw.durationSeconds < 0) return null;
	const pausedAt = raw.pausedAt ?? null;
	if (pausedAt !== null && !isFiniteNumber(pausedAt)) return null;
	return {
		startedAt: raw.startedAt,
		durationSeconds: raw.durationSeconds,
		pausedAt,
	};
}
