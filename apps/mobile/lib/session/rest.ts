// Rest timer of the guided session, a thin layer over the countdown engine (lib/timer/countdown.ts,
// ADR-0007). The state is when the rest started and how long it lasts: that is the shape kept in the
// versioned draft (ADR-0002), so a rest is never paused. Pure functions, unit-tested with `npm test`.
import * as countdown from "../timer/countdown.ts";

export type RestTimer = {
	/** Epoch milliseconds */
	startedAt: number;
	durationSeconds: number;
};

export type RestPhase = "resting" | "ready" | "done";

/** Last seconds of a rest: the lifter gets ready for the next set */
export const READY_SECONDS = countdown.READY_SECONDS;

function asCountdown(timer: RestTimer): countdown.Countdown {
	return {
		startedAt: timer.startedAt,
		durationSeconds: timer.durationSeconds,
		pausedAt: null,
	};
}

export function startRest(durationSeconds: number, now: number): RestTimer {
	const started = countdown.start(durationSeconds, now);
	return {
		startedAt: started.startedAt,
		durationSeconds: started.durationSeconds,
	};
}

export function restEndsAt(timer: RestTimer): number {
	return timer.startedAt + timer.durationSeconds * 1000;
}

/** Whole seconds left, rounded up so 0 only shows once the rest is over */
export function remainingSeconds(timer: RestTimer, now: number): number {
	return countdown.remainingSeconds(asCountdown(timer), now);
}

export function restPhase(timer: RestTimer, now: number): RestPhase {
	const current = countdown.phase(asCountdown(timer), now);
	return current === "done"
		? "done"
		: current === "ready"
			? "ready"
			: "resting";
}

/** Adds or removes time; never ends before now */
export function adjustRest(
	timer: RestTimer,
	deltaSeconds: number,
	now: number,
): RestTimer {
	const adjusted = countdown.adjust(asCountdown(timer), deltaSeconds, now);
	return { ...timer, durationSeconds: adjusted.durationSeconds };
}

/** Seconds from now until the end, for scheduling the notification; null once it is over */
export function secondsUntilEnd(timer: RestTimer, now: number): number | null {
	return countdown.secondsUntilEnd(asCountdown(timer), now);
}

export function formatRest(seconds: number): string {
	return countdown.format(seconds);
}
