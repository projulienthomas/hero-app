import assert from "node:assert/strict";
import { test } from "node:test";

import {
	aboutText,
	estimatedMinutes,
	journalMinutes,
	type TimedSlot,
} from "./duration.ts";

const reps = { rep_min: 8, rep_max: 12, hold_seconds: null, distance_m: null };

function slot(overrides: Partial<TimedSlot> = {}): TimedSlot {
	return {
		rest_seconds: null,
		movement: { measure: "reps", unilateral: false },
		set_prescriptions: [reps, reps, reps],
		...overrides,
	};
}

test("a day's length: its sets, the rests between them, both sides", () => {
	assert.equal(estimatedMinutes([]), null);
	// 20 s + 3 × 40 s
	assert.equal(estimatedMinutes([slot()]), 2);
	// + 2 × 90 s of rest
	assert.equal(estimatedMinutes([slot({ rest_seconds: 90 })]), 5);
	const oneSide = { measure: "reps" as const, unilateral: true };
	assert.equal(estimatedMinutes([slot({ movement: oneSide })]), 4);
	// Never zero, and rounded to 5 from 10 on
	const short = { ...reps, rep_min: 1, rep_max: 1 };
	assert.equal(estimatedMinutes([slot({ set_prescriptions: [short] })]), 1);
	assert.equal(
		estimatedMinutes(
			Array.from({ length: 4 }, () => slot({ rest_seconds: 90 })),
		),
		20,
	);
});

test("timed sets, holds, distances, and a slot without prescriptions", () => {
	const timed = { measure: "duration" as const, unilateral: false };
	const set = {
		rep_min: 300,
		rep_max: 300,
		hold_seconds: null,
		distance_m: null,
	};
	assert.equal(
		estimatedMinutes([slot({ movement: timed, set_prescriptions: [set] })]),
		5,
	);
	const hold = { rep_min: 5, rep_max: 5, hold_seconds: 30, distance_m: null };
	assert.equal(estimatedMinutes([slot({ set_prescriptions: [hold] })]), 3);
	const walk = {
		rep_min: null,
		rep_max: null,
		hold_seconds: null,
		distance_m: 400,
	};
	assert.equal(estimatedMinutes([slot({ set_prescriptions: [walk] })]), 7);
	assert.equal(estimatedMinutes([slot({ set_prescriptions: [] })]), 2);
});

test("in words", () => {
	assert.equal(aboutText(6), "Environ 6\u00a0min");
	assert.equal(aboutText(60), "Environ 1\u00a0h");
	assert.equal(aboutText(65), "Environ 1\u00a0h\u00a005");
	assert.equal(journalMinutes(16), 1);
	assert.equal(journalMinutes(45), 3);
});
