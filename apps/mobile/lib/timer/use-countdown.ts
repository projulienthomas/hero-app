// The timer (ADR-0007): its state on the device, a tick every 250 ms while it runs, the clock read
// again when the app comes back, and the end notification replaced whenever the countdown changes.
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import * as countdown from "./countdown";
import { scheduleEndAlert } from "./end-alert";
import { clampDuration, rememberDuration, type TimerState } from "./presets";
import {
	loadTimerState,
	peekTimerState,
	saveTimerState,
	subscribeTimerState,
} from "./storage";

/**
 * `endAlert: false` for a surface that only shows the countdown (the pill, the home row): the screens
 * that change it keep its end notification up to date.
 */
export function useCountdown(options: { endAlert?: boolean } = {}) {
	const [state, setState] = useState<TimerState | null>(null);
	const [now, setNow] = useState(() => Date.now());

	const current = state?.countdown ?? null;
	const phase = current ? countdown.phase(current, now) : null;
	const isRunning = phase === "running" || phase === "ready";

	// Every change goes through here: memory, the screens using it, then the device
	const apply = (change: (previous: TimerState) => TimerState) => {
		// The copy in memory is newer than this render's after two quick taps
		const previous = peekTimerState() ?? state;
		if (!previous) return;
		setNow(Date.now());
		saveTimerState(change(previous));
	};

	/** Starts a countdown of this duration, remembered among the last durations used */
	const startWith = (seconds: number, options: { remember?: boolean } = {}) =>
		apply((previous) => {
			// A prescribed duration (a rest, a hold) runs as written; the picker's bounds are for the timer's own
			const duration =
				options.remember === false
					? Math.max(1, Math.round(seconds))
					: clampDuration(seconds);
			return {
				countdown: countdown.start(duration, Date.now()),
				durationSeconds:
					options.remember === false ? previous.durationSeconds : duration,
				recent:
					options.remember === false
						? previous.recent
						: rememberDuration(previous.recent, duration),
			};
		});
	const setDuration = (seconds: number) =>
		apply((previous) => ({ ...previous, durationSeconds: seconds }));
	const pause = () =>
		apply((previous) => ({
			...previous,
			countdown: previous.countdown
				? countdown.pause(previous.countdown, Date.now())
				: null,
		}));
	const resume = () =>
		apply((previous) => ({
			...previous,
			countdown: previous.countdown
				? countdown.resume(previous.countdown, Date.now())
				: null,
		}));
	const adjust = (deltaSeconds: number) =>
		apply((previous) => ({
			...previous,
			countdown: previous.countdown
				? countdown.adjust(previous.countdown, deltaSeconds, Date.now())
				: null,
		}));
	const reset = () => apply((previous) => ({ ...previous, countdown: null }));

	useEffect(() => {
		let cancelled = false;
		const unsubscribe = subscribeTimerState((next) => {
			setState(next);
			setNow(Date.now());
		});
		loadTimerState().then((loaded) => {
			if (cancelled) return;
			setState(loaded);
			setNow(Date.now());
		});
		return () => {
			cancelled = true;
			unsubscribe();
		};
	}, []);

	// One notification for the end, replaced whenever the countdown changes; none while paused
	const end = current ? countdown.endsAt(current) : null;
	const durationLabel = current
		? countdown.format(current.durationSeconds)
		: "";
	const alertKey = state ? `${end}:${durationLabel}` : null;
	useEffect(() => {
		if (alertKey === null || options.endAlert === false) return;
		scheduleEndAlert("timer", end, {
			title: "Minuteur terminé",
			body: `Durée : ${durationLabel}`,
		});
	}, [alertKey]);

	// Tick only while running; coming back to the foreground reads the clock again
	useEffect(() => {
		if (!isRunning) return;
		const interval = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(interval);
	}, [isRunning]);
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (appState) => {
			if (appState === "active") setNow(Date.now());
		});
		return () => subscription.remove();
	}, []);

	return {
		isLoading: state === null,
		countdown: current,
		durationSeconds: state?.durationSeconds ?? null,
		recent: state?.recent ?? [],
		now,
		phase,
		isRunning,
		remainingSeconds: current ? countdown.remainingSeconds(current, now) : null,
		remainingShare: current ? countdown.remainingShare(current, now) : 1,
		endsAt: end,
		startWith,
		setDuration,
		pause,
		resume,
		adjust,
		reset,
	};
}
