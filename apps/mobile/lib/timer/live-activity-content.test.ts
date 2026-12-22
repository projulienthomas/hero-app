// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { adjust, pause, resume, start } from "./countdown.ts";
import {
	ACCENT_DARK,
	ACCENT_LIGHT,
	URL_SCHEME,
	activityUrl,
	parseActivityInputs,
	planActivity,
	type ActivityInput,
} from "./live-activity-content.ts";
import { DONE_VISIBLE_MS } from "./summary.ts";

const t0 = Date.UTC(2026, 11, 6, 9, 0, 0);
const url = activityUrl("timer");

function input(
	countdown: ActivityInput["countdown"],
	detail: string | null = null,
): ActivityInput {
	return { countdown, detail, url };
}

describe("Live Activity content", () => {
	test("no countdown: the activity ends", () => {
		assert.deepEqual(planActivity("timer", null, t0), { action: "end" });
		assert.deepEqual(planActivity("rest", null, t0), { action: "end" });
	});

	test("running: the system counts from the start to the end, stale at the end", () => {
		const plan = planActivity("timer", input(start(60, t0)), t0 + 5_000);
		assert.equal(plan.action, "show");
		if (plan.action !== "show") return;
		assert.deepEqual(plan.props, {
			title: "Minuteur",
			doneTitle: "Minuteur terminé",
			detail: "Durée : 1:00",
			state: "running",
			startedAt: t0,
			endsAt: t0 + 60_000,
			remaining: "1:00",
			progress: 1,
			accent: ACCENT_LIGHT,
			accentDark: ACCENT_DARK,
		});
		assert.equal(plan.staleDate, t0 + 60_000);
		assert.equal(plan.reviewAt, t0 + 60_000);
	});

	test("running props do not depend on the instant: nothing to write between two changes", () => {
		const countdown = start(90, t0);
		const early = planActivity("timer", input(countdown), t0 + 1_000);
		const later = planActivity("timer", input(countdown), t0 + 70_000);
		assert.deepEqual(early, later);
	});

	test("paused: frozen digits and bar, no stale date, nothing to review", () => {
		const paused = pause(start(90, t0), t0 + 30_000);
		const plan = planActivity("timer", input(paused), t0 + 600_000);
		assert.equal(plan.action, "show");
		if (plan.action !== "show") return;
		assert.equal(plan.props.state, "paused");
		assert.equal(plan.props.remaining, "1:00");
		assert.equal(plan.props.progress, 0.667);
		assert.equal(plan.staleDate, null);
		assert.equal(plan.reviewAt, null);
		// Same props whenever it is read while paused
		assert.deepEqual(planActivity("timer", input(paused), t0 + 40_000), plan);
	});

	test("resume and ±15 s move the end the system counts to", () => {
		const paused = pause(start(90, t0), t0 + 30_000);
		const resumed = resume(paused, t0 + 50_000);
		const plan = planActivity("timer", input(resumed), t0 + 50_000);
		assert.equal(plan.action === "show" && plan.props.endsAt, t0 + 110_000);
		assert.equal(plan.action === "show" && plan.staleDate, t0 + 110_000);

		const longer = adjust(start(60, t0), 15, t0 + 10_000);
		const plus = planActivity("timer", input(longer), t0 + 10_000);
		assert.equal(plus.action === "show" && plus.props.endsAt, t0 + 75_000);
		assert.equal(plus.action === "show" && plus.props.detail, "Durée : 1:15");

		const shorter = adjust(start(60, t0), -15, t0 + 10_000);
		const minus = planActivity("timer", input(shorter), t0 + 10_000);
		assert.equal(minus.action === "show" && minus.props.endsAt, t0 + 45_000);
	});

	test("over in the foreground: ends on « terminé », gone from the lock screen with the pill", () => {
		const plan = planActivity("timer", input(start(60, t0)), t0 + 60_250);
		assert.equal(plan.action, "finish");
		if (plan.action !== "finish") return;
		assert.equal(plan.props.state, "done");
		assert.equal(plan.props.remaining, "0:00");
		assert.equal(plan.props.progress, 0);
		assert.equal(plan.dismissAt, t0 + 60_000 + DONE_VISIBLE_MS);
	});

	test("over while the app was away: ends at once", () => {
		const plan = planActivity(
			"timer",
			input(start(60, t0)),
			t0 + 60_000 + DONE_VISIBLE_MS,
		);
		assert.equal(plan.action === "finish" && plan.dismissAt, null);
		const later = planActivity("rest", input(start(60, t0)), t0 + 3_600_000);
		assert.equal(later.action === "finish" && later.dismissAt, null);
	});

	test("a paused countdown shortened to its pause is over", () => {
		const paused = pause(start(60, t0), t0 + 20_000);
		const shortened = adjust(paused, -60, t0 + 30_000);
		const plan = planActivity("timer", input(shortened), t0 + 30_000);
		assert.equal(plan.action, "finish");
		assert.equal(plan.action === "finish" && plan.props.endsAt, t0 + 20_000);
	});

	test("the rest: its own titles and the next set as its line", () => {
		const plan = planActivity(
			"rest",
			{
				countdown: start(120, t0),
				detail: "Ensuite : Mouvement A, série 2",
				url: activityUrl("rest", "s1"),
			},
			t0,
		);
		assert.equal(plan.action === "show" && plan.props.title, "Repos");
		assert.equal(
			plan.action === "show" && plan.props.doneTitle,
			"Repos terminé",
		);
		assert.equal(
			plan.action === "show" && plan.props.detail,
			"Ensuite : Mouvement A, série 2",
		);
		const bare = planActivity("rest", input(start(120, t0)), t0);
		assert.equal(bare.action === "show" && bare.props.detail, "");
	});

	test("a tap opens the timer, or the guided session of the rest", () => {
		assert.equal(activityUrl("timer"), "hero-app://timer");
		assert.equal(
			activityUrl("rest", "a b/c"),
			"hero-app://guided-session?sessionId=a%20b%2Fc",
		);
		assert.equal(activityUrl("rest"), "hero-app://timer");
		const config = readFileSync(
			new URL("../../app.config.ts", import.meta.url),
			"utf8",
		);
		assert.match(config, new RegExp(`scheme: "${URL_SCHEME}"`));
	});

	test("inputs read back from the device: anything unusable is left out", () => {
		const timer = input(start(60, t0), "x");
		assert.deepEqual(
			parseActivityInputs(JSON.parse(JSON.stringify({ timer }))),
			{
				timer,
			},
		);
		assert.deepEqual(parseActivityInputs(null), {});
		assert.deepEqual(parseActivityInputs("x"), {});
		assert.deepEqual(
			parseActivityInputs({
				timer: { countdown: { startedAt: "x" }, url },
				rest: { countdown: start(30, t0) },
				other: timer,
			}),
			{},
		);
		assert.deepEqual(
			parseActivityInputs({
				rest: { countdown: start(30, t0), url, detail: 3 },
			}),
			{ rest: { countdown: start(30, t0), url, detail: null } },
		);
	});
});

// global.css writes the accent in oklch; the activity takes hex
function oklchToHex(l: number, c: number, h: number): string {
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const lms = [
		l + 0.3963377774 * a + 0.2158037573 * b,
		l - 0.1055613458 * a - 0.0638541728 * b,
		l - 0.0894841775 * a - 1.291485548 * b,
	].map((v) => v ** 3);
	const linear = [
		4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
		-1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
		-0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2],
	];
	return `#${linear
		.map((v) => {
			const x = Math.min(1, Math.max(0, v));
			const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
			return Math.round(s * 255)
				.toString(16)
				.padStart(2, "0");
		})
		.join("")}`;
}

test("the activity's color is the theme's accent text, light and dark", () => {
	const css = readFileSync(
		new URL("../../global.css", import.meta.url),
		"utf8",
	);
	const accents = [
		...css.matchAll(/--accent-text:\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g),
	];
	assert.equal(accents.length, 2);
	const [light, dark] = accents.map((m) =>
		oklchToHex(Number(m[1]), Number(m[2]), Number(m[3])),
	);
	assert.equal(ACCENT_LIGHT, light);
	assert.equal(ACCENT_DARK, dark);
});
