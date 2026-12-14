import assert from "node:assert/strict";
import { test } from "node:test";

import {
	distanceText,
	doseText,
	durationText,
	slotDoseLine,
} from "./dose-text.ts";

const set = (rep_min: number | null, rep_max: number | null, extra = {}) => ({
	rep_min,
	rep_max,
	...extra,
});

test("durations read in seconds, minutes, or both", () => {
	assert.equal(durationText(45), "45 s");
	assert.equal(durationText(60), "1 min");
	assert.equal(durationText(90), "1 min 30 s");
	assert.equal(durationText(1200), "20 min");
});

test("distances read in meters, or kilometers from 1 000 m", () => {
	assert.equal(distanceText(20), "20 m");
	assert.equal(distanceText(1500), "1,5 km");
	assert.equal(distanceText(2000), "2 km");
	assert.equal(distanceText(1050), "1050 m");
});

test("identical sets are counted", () => {
	assert.equal(
		doseText([set(8, 12), set(8, 12), set(8, 12)], "reps"),
		"3 × 8–12",
	);
	assert.equal(doseText([set(5, 5), set(5, 5)], "reps"), "2 × 5");
});

test("a hold per rep reads as tenues", () => {
	const hold = { hold_seconds: 5 };
	assert.equal(
		doseText([set(5, 5, hold), set(5, 5, hold)], "reps"),
		"2 × 5 tenues de 5 s",
	);
	assert.equal(
		doseText([set(1, 1, { hold_seconds: 30 })], "reps"),
		"1 tenue de 30 s",
	);
});

test("a single timed set has no count", () => {
	assert.equal(doseText([set(60, 60)], "duration"), "1 min");
	assert.equal(doseText([set(1200, 1200)], "duration"), "20 min");
	assert.equal(doseText([set(180, 300)], "duration"), "3–5 min");
	assert.equal(doseText([set(30, 45), set(30, 45)], "duration"), "2 × 30–45 s");
	assert.equal(doseText([set(45, 90)], "duration"), "45 s–1 min 30 s");
});

test("a distance replaces the reps", () => {
	const walk = { distance_m: 20 };
	assert.equal(
		doseText([set(1, 1, walk), set(1, 1, walk)], "reps"),
		"2 × 20 m",
	);
});

test("different sets are listed in order", () => {
	assert.equal(
		doseText([set(8, 12), set(8, 12), set(6, 8)], "reps"),
		"2 × 8–12 + 1 × 6–8",
	);
});

test("a set without a range counts as a set", () => {
	assert.equal(
		doseText([set(null, null), set(null, null)], "reps"),
		"2 séries",
	);
	assert.equal(doseText([set(null, 10)], "reps"), "10");
});

test("a set without a range reads its label", () => {
	assert.equal(
		doseText([set(null, null, { label: "AMRAP" })], "reps"),
		"AMRAP",
	);
});

test("no prescription reads as the default a session runs", () => {
	assert.equal(doseText([], "reps"), "3 × 8–12");
	assert.equal(doseText([], "duration"), "3 × 30–45 s");
});

test("a unilateral movement is done per side", () => {
	assert.equal(
		doseText([set(10, 10)], "reps", { unilateral: true }),
		"10 par côté",
	);
});

test("the line adds the effort cap and the rest", () => {
	assert.equal(
		slotDoseLine(
			{
				set_prescriptions: [
					set(5, 5, { hold_seconds: 5 }),
					set(5, 5, { hold_seconds: 5 }),
				],
				effort_cap: 4,
				rest_seconds: null,
			},
			"reps",
		),
		"2 × 5 tenues de 5 s · effort ≤ 4/10",
	);
	assert.equal(
		slotDoseLine(
			{ set_prescriptions: [set(8, 12)], effort_cap: null, rest_seconds: 90 },
			"reps",
		),
		"8–12 · repos 1 min 30 s",
	);
	assert.equal(
		slotDoseLine(
			{ set_prescriptions: [set(8, 12)], effort_cap: 3.5, rest_seconds: 90 },
			"reps",
			{ rest: false },
		),
		"8–12 · effort ≤ 3,5/10",
	);
});
