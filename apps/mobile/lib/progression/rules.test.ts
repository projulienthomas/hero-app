// The duration and volume_then_load progression rules. The other rules are tested in engine.test.ts,
// unchanged by these two.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	computeTargets,
	DEFAULT_DURATION_STEP,
	type PerformedSet,
	type SetPrescription,
} from "./engine.ts";
import { performanceHistory } from "./history.ts";
import { increaseSentence } from "./reason-text.ts";

const sets = (count: number, repMin: number, repMax: number): SetPrescription[] =>
	Array.from({ length: count }, (_, i) => ({
		position: i + 1,
		repMin,
		repMax,
		loadRule: i === 0 ? "none" : "same",
		loadValue: null,
	}));

const held = (seconds: number[], target?: number, weight = 0): PerformedSet[] =>
	seconds.map((reps) => ({
		reps,
		weight,
		...(target !== undefined ? { targetReps: target } : {}),
	}));

test("duration: every target goes up by the step once every set held its own", () => {
	const prescriptions = sets(3, 10, 10);
	// First time: the prescription, nothing to read yet
	const first = computeTargets({
		prescriptions,
		progressionRule: "duration",
		lastSets: [],
		noLoad: true,
		timed: true,
		step: 5,
	});
	assert.deepEqual(
		first.map((t) => [t.repMin, t.repMax, t.reason]),
		[
			[10, 10, "calibration"],
			[10, 10, "calibration"],
			[10, 10, "calibration"],
		],
	);
	// Every set held 10 s: 15 s next time
	const up = computeTargets({
		prescriptions,
		progressionRule: "duration",
		lastSets: held([10, 12, 10], 10),
		noLoad: true,
		timed: true,
		step: 5,
	});
	assert.deepEqual(
		up.map((t) => [t.repMin, t.repMax, t.weight, t.reason]),
		[
			[15, 15, null, "increase"],
			[15, 15, null, "increase"],
			[15, 15, null, "increase"],
		],
	);
	// The last target was 15 s and one set held 12 s: 15 s again
	const stay = computeTargets({
		prescriptions,
		progressionRule: "duration",
		lastSets: held([15, 15, 12], 15),
		noLoad: true,
		timed: true,
		step: 5,
	});
	assert.deepEqual(
		stay.map((t) => [t.repMax, t.reason]),
		[
			[15, "repeat"],
			[15, "repeat"],
			[15, "repeat"],
		],
	);
	// Without a kept target, the top of the range is the target; without a step, 5 s
	const noTarget = computeTargets({
		prescriptions: sets(2, 20, 30),
		progressionRule: "duration",
		lastSets: held([30, 31]),
		noLoad: true,
		timed: true,
	});
	assert.deepEqual(
		noTarget.map((t) => t.repMax),
		[30 + DEFAULT_DURATION_STEP, 31 + DEFAULT_DURATION_STEP],
	);
	// With a load, the load stays
	const loaded = computeTargets({
		prescriptions: sets(2, 30, 30),
		progressionRule: "duration",
		lastSets: held([30, 30], 30, 4),
		timed: true,
		step: 10,
	});
	assert.deepEqual(
		loaded.map((t) => [t.weight, t.repMax]),
		[
			[4, 40],
			[4, 40],
		],
	);
});

test("volume_then_load: a rep more per set up to the top, then the load and back to the bottom", () => {
	const prescriptions = sets(3, 8, 12);
	const climb = computeTargets({
		prescriptions,
		progressionRule: "volume_then_load",
		lastSets: [
			{ reps: 9, weight: 1 },
			{ reps: 12, weight: 1 },
			{ reps: 7, weight: 1 },
		],
		increment: 0.5,
	});
	assert.deepEqual(
		climb.map((t) => [t.weight, t.repMin, t.repMax, t.reason]),
		[
			[1, 10, 10, "repeat"],
			[1, 12, 12, "repeat"],
			[1, 8, 8, "repeat"],
		],
	);
	const top = computeTargets({
		prescriptions,
		progressionRule: "volume_then_load",
		lastSets: [
			{ reps: 12, weight: 1 },
			{ reps: 12, weight: 1 },
			{ reps: 13, weight: 1 },
		],
		increment: 0.5,
	});
	assert.deepEqual(
		top.map((t) => [t.weight, t.repMin, t.repMax, t.reason]),
		[
			[1.5, 8, 8, "increase"],
			[1.5, 8, 8, "increase"],
			[1.5, 8, 8, "increase"],
		],
	);
	// Without a load: the reps stay at the top
	const noLoad = computeTargets({
		prescriptions,
		progressionRule: "volume_then_load",
		lastSets: [
			{ reps: 12, weight: 0 },
			{ reps: 12, weight: 0 },
			{ reps: 12, weight: 0 },
		],
		noLoad: true,
	});
	assert.deepEqual(
		noLoad.map((t) => [t.weight, t.repMax, t.reason]),
		[
			[null, 12, "repeat"],
			[null, 12, "repeat"],
			[null, 12, "repeat"],
		],
	);
	// A set added since the last time is derived from the one before it
	const added = computeTargets({
		prescriptions: sets(2, 8, 12),
		progressionRule: "volume_then_load",
		lastSets: [{ reps: 10, weight: 20 }],
	});
	assert.deepEqual(
		added.map((t) => [t.weight, t.repMin, t.repMax, t.reason]),
		[
			[20, 11, 11, "repeat"],
			[20, 8, 12, "derived"],
		],
	);
	// No history: the lifter finds the load, as with the other rules
	assert.equal(
		computeTargets({
			prescriptions,
			progressionRule: "volume_then_load",
			lastSets: [],
		})[0].reason,
		"calibration",
	);
});

test("the target kept with each logged set reaches the duration rule", () => {
	const [last] = performanceHistory([
		{
			created_at: "2026-06-10T10:00:00.000Z",
			sessions: { date_session: "2026-06-10T10:00:00.000Z" },
			logged_sets: [
				{
					set_order: 1,
					weight: 0,
					reps: 0,
					kind: "working",
					side: null,
					duration_seconds: 20,
					target_rep_max: 20,
				},
				{
					set_order: 2,
					weight: 0,
					reps: 0,
					kind: "working",
					side: null,
					duration_seconds: 18,
				},
			],
		},
	]);
	assert.deepEqual(last, [
		{ reps: 20, weight: 0, targetReps: 20 },
		{ reps: 18, weight: 0 },
	]);
});

test("why a target goes up, by rule", () => {
	assert.match(increaseSentence("duration"), /la durée monte/);
	assert.match(increaseSentence("volume_then_load"), /repartent du bas/);
	assert.match(increaseSentence("all_sets"), /Toutes tes séries/);
	assert.match(increaseSentence("per_set"), /Tu as atteint le haut/);
});

test("duration: sets logged by hand, without a target, go up from the seconds held", () => {
	const next = computeTargets({
		prescriptions: sets(2, 30, 30),
		progressionRule: "duration",
		lastSets: held([35, 35]),
		noLoad: true,
		timed: true,
		step: 5,
	});
	assert.deepEqual(
		next.map((t) => [t.repMin, t.reason]),
		[
			[40, "increase"],
			[40, "increase"],
		],
	);
});

test("duration: each set logged by hand goes up from its own seconds", () => {
	const next = computeTargets({
		prescriptions: [...sets(1, 30, 30), { ...sets(2, 60, 60)[1] }],
		progressionRule: "duration",
		lastSets: held([35, 65]),
		noLoad: true,
		timed: true,
		step: 5,
	});
	assert.deepEqual(
		next.map((t) => t.repMax),
		[40, 70],
	);
});
