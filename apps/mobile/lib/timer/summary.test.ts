// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { adjust, pause, start } from "./countdown.ts";
import {
	DONE_VISIBLE_MS,
	PILL_GAP,
	pillBottom,
	pillPlacement,
	pillShownForMs,
	spokenDuration,
	summarize,
} from "./summary.ts";

const t0 = Date.UTC(2026, 11, 6, 9, 0, 0);

describe("timer summary", () => {
	test("idle: no countdown, with the last duration started when there is one", () => {
		assert.deepEqual(summarize(null, [], t0), {
			kind: "idle",
			lastSeconds: null,
			accessibilityLabel: "Minuteur",
		});
		const idle = summarize(null, [90, 45], t0);
		assert.equal(idle.kind, "idle");
		assert.equal(idle.kind === "idle" && idle.lastSeconds, 90);
		assert.equal(
			idle.accessibilityLabel,
			"Minuteur, dernière durée 1 minute 30 secondes",
		);
	});

	test("running, then the last seconds", () => {
		const countdown = start(120, t0);
		const running = summarize(countdown, [120], t0 + 30_000);
		assert.equal(running.kind, "running");
		assert.equal(running.digits, "1:30");
		assert.equal(running.stateLabel, "En cours");
		assert.equal(
			running.accessibilityLabel,
			"Minuteur en cours : reste 1 minute 30 secondes",
		);
		assert.equal(running.doneHidesInMs, null);

		const ready = summarize(countdown, [120], t0 + 115_000);
		assert.equal(ready.kind, "ready");
		assert.equal(ready.digits, "0:05");
		assert.equal(ready.stateLabel, "Prépare-toi");
	});

	test("paused: the time left is frozen", () => {
		const paused = pause(start(90, t0), t0 + 30_000);
		const summary = summarize(paused, [], t0 + 600_000);
		assert.equal(summary.kind, "paused");
		assert.equal(summary.digits, "1:00");
		assert.equal(
			summary.accessibilityLabel,
			"Minuteur en pause : reste 1 minute",
		);
	});

	test("+15 s shows at once: the summary reads the countdown, not a tick count", () => {
		const longer = adjust(start(60, t0), 15, t0 + 10_000);
		const summary = summarize(longer, [], t0 + 10_000);
		assert.ok(summary.kind !== "idle");
		assert.equal(summary.digits, "1:05");
	});

	test("over: « Terminé » for a moment, then idle", () => {
		const countdown = start(60, t0);
		const done = summarize(countdown, [60], t0 + 60_000);
		assert.equal(done.kind, "done");
		assert.equal(done.digits, "0:00");
		assert.equal(done.stateLabel, "Terminé");
		assert.equal(done.accessibilityLabel, "Minuteur terminé");
		assert.equal(done.doneHidesInMs, DONE_VISIBLE_MS);

		const later = summarize(countdown, [60], t0 + 60_000 + 5000);
		assert.ok(later.kind === "done");
		assert.equal(later.doneHidesInMs, DONE_VISIBLE_MS - 5000);

		const gone = summarize(countdown, [60], t0 + 60_000 + DONE_VISIBLE_MS);
		assert.equal(gone.kind, "idle");
		// Back in the app an hour after the end: nothing left to show
		assert.equal(summarize(countdown, [60], t0 + 3_600_000).kind, "idle");
	});

	test("a paused countdown shortened to its pause is over at its pause", () => {
		const shortened = adjust(
			pause(start(90, t0), t0 + 30_000),
			-120,
			t0 + 31_000,
		);
		const summary = summarize(shortened, [], t0 + 31_000);
		assert.ok(summary.kind === "done");
		assert.equal(summary.doneHidesInMs, DONE_VISIBLE_MS - 1000);
	});

	test("how long the pill stays shown: until « Terminé » gives way, for good while paused", () => {
		assert.equal(pillShownForMs(null, t0), null);
		const running = start(60, t0);
		assert.equal(pillShownForMs(running, t0), 60_000 + DONE_VISIBLE_MS);
		assert.equal(
			pillShownForMs(running, t0 + 60_000 + 5_000),
			DONE_VISIBLE_MS - 5_000,
		);
		assert.equal(pillShownForMs(running, t0 + 60_000 + DONE_VISIBLE_MS), null);
		assert.equal(
			pillShownForMs(pause(running, t0 + 10_000), t0 + 20_000),
			Infinity,
		);
	});

	test("durations for screen readers", () => {
		assert.equal(spokenDuration(0), "0 seconde");
		assert.equal(spokenDuration(1), "1 seconde");
		assert.equal(spokenDuration(45), "45 secondes");
		assert.equal(spokenDuration(60), "1 minute");
		assert.equal(spokenDuration(125), "2 minutes 5 secondes");
		assert.equal(spokenDuration(3725), "1 heure 2 minutes 5 secondes");
	});
});

describe("timer pill placement", () => {
	test("shown on the tabs, above their bar", () => {
		assert.deepEqual(pillPlacement(["(protected)", "(tabs)"]), {
			isVisible: true,
			isAboveTabBar: true,
		});
		assert.deepEqual(pillPlacement(["(protected)", "(tabs)", "journal"]), {
			isVisible: true,
			isAboveTabBar: true,
		});
	});

	test("shown on a pushed screen, without a tab bar under it", () => {
		assert.deepEqual(pillPlacement(["(protected)", "session", "[id]"]), {
			isVisible: true,
			isAboveTabBar: false,
		});
		// Consulting a logged exercise is not logging one
		assert.equal(
			pillPlacement(["(protected)", "logged-exercise", "[id]"]).isVisible,
			true,
		);
	});

	test("hidden where the countdown or the screen's own actions already are", () => {
		assert.equal(pillPlacement(["(protected)", "timer"]).isVisible, false);
		assert.equal(
			pillPlacement(["(protected)", "logged-exercise", "new"]).isVisible,
			false,
		);
		assert.equal(
			pillPlacement(["(protected)", "guided-session"]).isVisible,
			false,
		);
	});

	test("its distance from the bottom of the window", () => {
		assert.equal(
			pillBottom({
				isAboveTabBar: true,
				insetBottom: 34,
				isCompactTabBar: false,
			}),
			49 + 34 + PILL_GAP,
		);
		assert.equal(
			pillBottom({
				isAboveTabBar: true,
				insetBottom: 21,
				isCompactTabBar: true,
			}),
			32 + 21 + PILL_GAP,
		);
		assert.equal(
			pillBottom({
				isAboveTabBar: false,
				insetBottom: 34,
				isCompactTabBar: false,
			}),
			34 + PILL_GAP,
		);
	});
});
