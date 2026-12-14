import assert from "node:assert/strict";
import { test } from "node:test";

import {
	chronoSeconds,
	entrySets,
	entryText,
	prefilledEntry,
	uniformEntry,
	type QuickSlot,
} from "./quick-routine.ts";

const holds: QuickSlot = {
	id: "slot-a",
	movementId: "movement-a",
	measure: "reps",
	set_prescriptions: [
		{ rep_min: 5, rep_max: 5, hold_seconds: 5 },
		{ rep_min: 5, rep_max: 5, hold_seconds: 5 },
	],
};

const timed: QuickSlot = {
	id: "slot-b",
	movementId: "movement-b",
	measure: "duration",
	set_prescriptions: [{ rep_min: 180, rep_max: 300 }],
};

test("a tick records the prescription, at the low end of a range", () => {
	assert.deepEqual(prefilledEntry(holds), {
		weight: 0,
		sets: [
			{ value: 5, holdSeconds: 5, distanceM: null },
			{ value: 5, holdSeconds: 5, distanceM: null },
		],
	});
	assert.equal(prefilledEntry(timed).sets[0].value, 180);
	assert.equal(entryText(prefilledEntry(holds), "reps"), "2 × 5 tenues de 5 s");
	assert.equal(entryText(prefilledEntry(timed), "duration"), "3 min");
});

test("a slot without prescriptions gets the default sets", () => {
	const entry = prefilledEntry({ ...holds, set_prescriptions: [] });
	assert.equal(entry.sets.length, 3);
	assert.equal(entry.sets[0].value, 8);
});

test("a distance without reps counts one rep", () => {
	const entry = prefilledEntry({
		...holds,
		set_prescriptions: [{ rep_min: null, rep_max: null, distance_m: 400 }],
	});
	assert.deepEqual(entry.sets, [
		{ value: 1, holdSeconds: null, distanceM: 400 },
	]);
	assert.equal(entryText(entry, "reps"), "400 m");
});

test("an entry changed by hand is uniform and keeps one set at least", () => {
	const entry = uniformEntry({
		setCount: 0,
		value: 4,
		holdSeconds: 10,
		distanceM: null,
		weight: 2.5,
	});
	assert.equal(entry.sets.length, 1);
	assert.equal(entryText(entry, "reps"), "4 tenues de 10 s à 2,5 kg");
});

test("the sets saved keep the prescription as target", () => {
	const sets = entrySets(
		holds,
		prefilledEntry(holds),
		"2026-12-14T08:00:00.000Z",
	);
	assert.equal(sets.length, 2);
	assert.deepEqual(sets[0], {
		weight: 0,
		reps: 5,
		duration_seconds: null,
		hold_seconds: 5,
		distance_m: null,
		kind: "working",
		side: null,
		completed_at: "2026-12-14T08:00:00.000Z",
		target_weight: null,
		target_rep_min: 5,
		target_rep_max: 5,
		target_reason: null,
	});
	const [timedSet] = entrySets(
		timed,
		prefilledEntry(timed),
		"2026-12-14T08:00:00.000Z",
	);
	assert.equal(timedSet.reps, 0);
	assert.equal(timedSet.duration_seconds, 180);
});

test("a unilateral slot logs each set on both sides", () => {
	const sets = entrySets(
		{ ...holds, unilateral: true },
		prefilledEntry(holds),
		"2026-12-14T08:00:00.000Z",
	);
	assert.deepEqual(
		sets.map((set) => set.side),
		["left", "right", "left", "right"],
	);
});

test("the chrono counts the hold, else a timed set", () => {
	assert.equal(
		chronoSeconds(
			prefilledEntry({
				...holds,
				set_prescriptions: [
					{ rep_min: 5, rep_max: 5 },
					{ rep_min: 5, rep_max: 5, hold_seconds: 10 },
				],
			}),
			"reps",
		),
		10,
		"a hold on a later set",
	);
	assert.equal(chronoSeconds(prefilledEntry(holds), "reps"), 5);
	assert.equal(chronoSeconds(prefilledEntry(timed), "duration"), 180);
	assert.equal(
		chronoSeconds(
			prefilledEntry({
				...holds,
				set_prescriptions: [{ rep_min: 8, rep_max: 12 }],
			}),
			"reps",
		),
		null,
	);
});
