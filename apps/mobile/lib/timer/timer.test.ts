// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
	adjust,
	endsAt,
	format,
	parseCountdown,
	pause,
	phase,
	remainingSeconds,
	remainingShare,
	resume,
	secondsUntilEnd,
	start,
} from "./countdown.ts";
import {
	DEFAULT_SECONDS,
	DEFAULT_TIMER_STATE,
	MAX_SECONDS,
	MIN_SECONDS,
	RECENT_LIMIT,
	clampDuration,
	joinDuration,
	parseTimerState,
	recentChips,
	rememberDuration,
	splitDuration,
} from "./presets.ts";

const t0 = Date.UTC(2026, 11, 6, 9, 0, 0);

describe("countdown", () => {
	test("time left comes from the clock, not from ticks", () => {
		const countdown = start(120, t0);
		assert.equal(remainingSeconds(countdown, t0), 120);
		assert.equal(remainingSeconds(countdown, t0 + 500), 120, "rounded up");
		assert.equal(remainingSeconds(countdown, t0 + 60_000), 60);
		assert.equal(phase(countdown, t0 + 60_000), "running");
		assert.equal(phase(countdown, t0 + 111_000), "ready");
		assert.equal(phase(countdown, t0 + 120_000), "done");
		assert.equal(remainingSeconds(countdown, t0 + 3_600_000), 0);
		assert.equal(endsAt(countdown), t0 + 120_000);
		assert.equal(remainingShare(countdown, t0 + 30_000), 0.75);
	});

	test("pause freezes the time left, resume picks it up where it was", () => {
		const running = start(90, t0);
		const paused = pause(running, t0 + 30_000);
		assert.equal(paused.pausedAt, t0 + 30_000);
		assert.equal(endsAt(paused), null, "no end while paused");
		assert.equal(secondsUntilEnd(paused, t0 + 40_000), null);
		// Ten minutes in the background while paused: nothing moves
		assert.equal(remainingSeconds(paused, t0 + 630_000), 60);
		assert.equal(phase(paused, t0 + 630_000), "paused");
		const resumed = resume(paused, t0 + 630_000);
		assert.equal(resumed.pausedAt, null);
		assert.equal(remainingSeconds(resumed, t0 + 630_000), 60);
		assert.equal(endsAt(resumed), t0 + 690_000);
		assert.equal(phase(resumed, t0 + 690_000), "done");
	});

	test("pause and resume are no-ops when they do not apply", () => {
		const running = start(30, t0);
		assert.equal(resume(running, t0 + 1000), running, "not paused");
		const paused = pause(running, t0 + 1000);
		assert.equal(pause(paused, t0 + 5000), paused, "already paused");
		assert.equal(pause(running, t0 + 30_000), running, "already over");
	});

	test("adding or removing time never ends before now", () => {
		const countdown = start(90, t0);
		assert.equal(adjust(countdown, 15, t0).durationSeconds, 105);
		assert.equal(adjust(countdown, -15, t0).durationSeconds, 75);
		const shortened = adjust(countdown, -120, t0 + 40_000);
		assert.equal(shortened.durationSeconds, 40);
		assert.equal(remainingSeconds(shortened, t0 + 40_000), 0);
		assert.equal(phase(shortened, t0 + 40_000), "done");
	});

	test("while paused, time is adjusted from the pause, not from now", () => {
		const paused = pause(start(90, t0), t0 + 30_000);
		const shortened = adjust(paused, -120, t0 + 300_000);
		assert.equal(shortened.durationSeconds, 30, "ends at the pause at most");
		const longer = adjust(paused, 15, t0 + 300_000);
		assert.equal(remainingSeconds(longer, t0 + 300_000), 75);
		assert.equal(longer.pausedAt, paused.pausedAt);
	});

	test("a clock set back or forward never gives an absurd time left", () => {
		const countdown = start(60, t0);
		// Clock set back an hour: as if nothing had elapsed
		assert.equal(remainingSeconds(countdown, t0 - 3_600_000), 60);
		assert.equal(phase(countdown, t0 - 3_600_000), "running");
		assert.equal(remainingShare(countdown, t0 - 3_600_000), 1);
		// Clock set forward a day: over, not negative
		assert.equal(remainingSeconds(countdown, t0 + 86_400_000), 0);
		assert.equal(remainingShare(countdown, t0 + 86_400_000), 0);
		// Paused, then the clock goes back before the pause: resume adds no time
		const paused = pause(countdown, t0 + 20_000);
		const resumed = resume(paused, t0 + 10_000);
		assert.equal(resumed.startedAt, t0);
		assert.equal(remainingSeconds(resumed, t0 + 20_000), 40);
	});

	test("the notification is scheduled for the end, and not once it is over", () => {
		const countdown = start(90, t0);
		assert.equal(secondsUntilEnd(countdown, t0 + 30_000), 60);
		assert.equal(secondsUntilEnd(countdown, t0 + 90_000), null);
	});

	test("format", () => {
		assert.equal(format(0), "0:00");
		assert.equal(format(5), "0:05");
		assert.equal(format(90), "1:30");
		assert.equal(format(600), "10:00");
		assert.equal(format(3725), "1:02:05");
		assert.equal(format(-3), "0:00");
	});

	test("a countdown read back from the device is checked", () => {
		assert.deepEqual(
			parseCountdown({ startedAt: t0, durationSeconds: 60 }),
			{ startedAt: t0, durationSeconds: 60, pausedAt: null },
			"a missing pause is running",
		);
		assert.equal(parseCountdown(null), null);
		assert.equal(parseCountdown({ startedAt: "x", durationSeconds: 60 }), null);
		assert.equal(parseCountdown({ startedAt: t0, durationSeconds: -1 }), null);
		assert.equal(
			parseCountdown({ startedAt: t0, durationSeconds: 60, pausedAt: "x" }),
			null,
		);
	});
});

describe("timer presets", () => {
	test("durations stay within the bounds", () => {
		assert.equal(clampDuration(0), MIN_SECONDS);
		assert.equal(clampDuration(1), MIN_SECONDS);
		assert.equal(clampDuration(90.4), 90);
		assert.equal(clampDuration(10_000), MAX_SECONDS);
		assert.equal(clampDuration(Number.NaN), DEFAULT_SECONDS);
	});

	test("the last durations used: newest first, no duplicate, limited", () => {
		let recent: number[] = [];
		recent = rememberDuration(recent, 45);
		recent = rememberDuration(recent, 90);
		recent = rememberDuration(recent, 45);
		assert.deepEqual(recent, [45, 90]);
		recent = rememberDuration(recent, 200);
		recent = rememberDuration(recent, 75);
		assert.equal(recent.length, RECENT_LIMIT);
		assert.deepEqual(recent, [75, 200, 45]);
		assert.deepEqual(rememberDuration([], 0), [MIN_SECONDS], "bounded");
	});

	test("a recent duration already shown as a preset is not repeated", () => {
		assert.deepEqual(recentChips([45, 90, 200]), [45, 200]);
	});

	test("minutes and seconds for the picker", () => {
		assert.deepEqual(splitDuration(95), { minutes: 1, seconds: 35 });
		assert.deepEqual(splitDuration(MAX_SECONDS + 100), {
			minutes: 59,
			seconds: 59,
		});
		assert.equal(joinDuration(2, 30), 150);
		assert.equal(joinDuration(0, 0), 0);
	});

	test("the state read back from the device falls back to the defaults", () => {
		assert.deepEqual(parseTimerState(null), DEFAULT_TIMER_STATE);
		assert.deepEqual(parseTimerState("garbage"), DEFAULT_TIMER_STATE);
		const state = parseTimerState({
			countdown: { startedAt: t0, durationSeconds: 60, pausedAt: t0 + 1000 },
			durationSeconds: 60,
			recent: [60, "x", 100_000, 30, 45],
		});
		assert.deepEqual(state.countdown, {
			startedAt: t0,
			durationSeconds: 60,
			pausedAt: t0 + 1000,
		});
		assert.deepEqual(state.recent, [60, MAX_SECONDS, 30]);
		assert.equal(
			parseTimerState({ durationSeconds: 1 }).durationSeconds,
			MIN_SECONDS,
		);
	});
});
