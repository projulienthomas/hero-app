// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
	computeTargets,
	deloadWeight,
	floorToIncrement,
	reentryWeight,
	stagnates,
	storedReason,
	roundToIncrement,
	type SetPrescription,
	upperHalfThreshold,
	warmupRamp,
} from "./engine.ts";

const topSetAndBackOffs: SetPrescription[] = [
	{ position: 1, repMin: 4, repMax: 6, loadRule: "none", loadValue: null },
	{ position: 2, repMin: 6, repMax: 8, loadRule: "percent", loadValue: -10 },
	{ position: 3, repMin: 8, repMax: 10, loadRule: "percent", loadValue: -10 },
];

const straight = (
	repMin: number,
	repMax: number,
	sets = 3,
): SetPrescription[] =>
	Array.from({ length: sets }, (_, i) => ({
		position: i + 1,
		repMin,
		repMax,
		loadRule: i === 0 ? "none" : "same",
		loadValue: null,
	}));

describe("computeTargets, per set (top set and back-off sets)", () => {
	test("each set goes up on its own once it reaches the top of its range", () => {
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: [
				{ weight: 80, reps: 6 }, // top of 4-6: +2.5
				{ weight: 72.5, reps: 7 }, // 7 of 6-8: stays
				{ weight: 65, reps: 10 }, // top of 8-10: +2.5
			],
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[82.5, "increase"],
				[72.5, "repeat"],
				[67.5, "increase"],
			],
		);
	});

	test("a set without history is derived from the previous target", () => {
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: [{ weight: 80, reps: 5 }],
		});
		// 80 × 0.9 = 72 → 72.5 on a 2.5 kg increment; 72.5 × 0.9 = 65.25 → 65
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[80, "repeat"],
				[72.5, "derived"],
				[65, "derived"],
			],
		);
	});

	test("dumbbells use their own increment", () => {
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs.slice(0, 1),
			progressionRule: "per_set",
			lastSets: [{ weight: 30, reps: 6 }],
			increment: 2,
		});
		assert.equal(targets[0].weight, 32);
	});
});

describe("computeTargets, all sets (straight sets)", () => {
	test("load goes up only when every set is in the upper half of the range", () => {
		const up = computeTargets({
			prescriptions: straight(8, 12),
			progressionRule: "all_sets",
			lastSets: [
				{ weight: 14, reps: 12 },
				{ weight: 14, reps: 11 },
				{ weight: 14, reps: 10 },
			],
			increment: 2,
		});
		assert.deepEqual(
			up.map((t) => [t.weight, t.reason]),
			[
				[16, "increase"],
				[16, "increase"],
				[16, "increase"],
			],
		);

		const notYet = computeTargets({
			prescriptions: straight(8, 12),
			progressionRule: "all_sets",
			lastSets: [
				{ weight: 14, reps: 12 },
				{ weight: 14, reps: 10 },
				{ weight: 14, reps: 8 },
			],
			increment: 2,
		});
		assert.ok(notYet.every((t) => t.weight === 14 && t.reason === "repeat"));
	});

	test("a missing set blocks the increase", () => {
		const targets = computeTargets({
			prescriptions: straight(10, 15),
			progressionRule: "all_sets",
			lastSets: [
				{ weight: 20, reps: 15 },
				{ weight: 20, reps: 14 },
			],
		});
		assert.deepEqual(
			targets.map((t) => t.reason),
			["repeat", "repeat", "derived"],
		);
	});
});

describe("computeTargets, edge cases", () => {
	test("no history: calibration, no load proposed", () => {
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: [],
		});
		assert.ok(
			targets.every((t) => t.weight === null && t.reason === "calibration"),
		);
		assert.deepEqual(
			targets.map((t) => [t.repMin, t.repMax]),
			[
				[4, 6],
				[6, 8],
				[8, 10],
			],
		);
	});

	test("manual progression repeats the last loads", () => {
		const targets = computeTargets({
			prescriptions: straight(6, 10),
			progressionRule: "manual",
			lastSets: [
				{ weight: 100, reps: 10 },
				{ weight: 100, reps: 10 },
				{ weight: 100, reps: 10 },
			],
		});
		assert.ok(targets.every((t) => t.weight === 100));
	});

	test("ascending sets keep their own loads", () => {
		const ascending: SetPrescription[] = [
			{
				position: 1,
				repMin: 12,
				repMax: 15,
				loadRule: "none",
				loadValue: null,
			},
			{ position: 2, repMin: 8, repMax: 12, loadRule: "step", loadValue: 2 },
			{ position: 3, repMin: 6, repMax: 10, loadRule: "step", loadValue: 2 },
		];
		const targets = computeTargets({
			prescriptions: ascending,
			progressionRule: "all_sets",
			lastSets: [{ weight: 12, reps: 15 }],
			increment: 2,
		});
		assert.deepEqual(
			targets.map((t) => t.weight),
			[12, 14, 16],
		);
	});
});

describe("helpers", () => {
	test("upper half of a rep range", () => {
		assert.equal(upperHalfThreshold(8, 12), 10);
		assert.equal(upperHalfThreshold(10, 15), 13);
	});

	test("rounding to the increment", () => {
		assert.equal(roundToIncrement(72, 2.5), 72.5);
		assert.equal(roundToIncrement(65.25, 2.5), 65);
		assert.equal(roundToIncrement(-3, 2.5), 0);
	});

	test("coming back after an alternative restarts about 5 % lighter", () => {
		assert.equal(reentryWeight(90), 85);
	});

	test("warm-up ramp from the empty bar, fewer reps near the working load", () => {
		const ramp = warmupRamp({ workingWeight: 65, stepPerSide: 5 });
		assert.deepEqual(
			ramp.map((s) => s.weight),
			[20, 30, 40, 50],
		);
		assert.equal(ramp[0].reps, 8);
		assert.ok(ramp[ramp.length - 1].reps <= 3);
		assert.deepEqual(warmupRamp({ workingWeight: 20 }), []);
	});
});

describe("computeTargets, movement done without a load", () => {
	const lastAtTop = [
		{ weight: 0, reps: 12 },
		{ weight: 0, reps: 12 },
		{ weight: 0, reps: 12 },
	];

	test("a loaded movement at 0 kg still goes up: the control case", () => {
		const targets = computeTargets({
			prescriptions: straight(8, 12),
			progressionRule: "per_set",
			lastSets: lastAtTop,
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[2.5, "increase"],
				[2.5, "increase"],
				[2.5, "increase"],
			],
		);
	});

	for (const progressionRule of ["per_set", "all_sets", "manual"] as const) {
		test(`${progressionRule}: no load is ever proposed, even at the top of the range`, () => {
			const targets = computeTargets({
				prescriptions: straight(8, 12),
				progressionRule,
				lastSets: lastAtTop,
				noLoad: true,
			});
			assert.deepEqual(
				targets.map((t) => [t.weight, t.repMin, t.repMax, t.reason]),
				[
					[null, 8, 12, "repeat"],
					[null, 8, 12, "repeat"],
					[null, 8, 12, "repeat"],
				],
			);
		});
	}

	test("load rules between sets are ignored", () => {
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: [{ weight: 0, reps: 6 }],
			noLoad: true,
		});
		assert.deepEqual(
			targets.map((t) => [t.position, t.weight, t.reason]),
			[
				[1, null, "repeat"],
				[2, null, "repeat"],
				[3, null, "repeat"],
			],
		);
	});

	test("a load logged before the movement was set without one is not carried over", () => {
		const targets = computeTargets({
			prescriptions: straight(8, 12, 2),
			progressionRule: "all_sets",
			lastSets: [
				{ weight: 5, reps: 12 },
				{ weight: 5, reps: 12 },
			],
			noLoad: true,
		});
		assert.deepEqual(
			targets.map((t) => t.weight),
			[null, null],
		);
	});

	test("no history: calibration, with the rep range and no load", () => {
		const targets = computeTargets({
			prescriptions: straight(30, 45, 2),
			progressionRule: "per_set",
			lastSets: [],
			noLoad: true,
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.repMin, t.repMax, t.reason]),
			[
				[null, 30, 45, "calibration"],
				[null, 30, 45, "calibration"],
			],
		);
	});
});

describe("computeTargets, sets logged without reps", () => {
	test("an empty set of the last performance is not a set to repeat", () => {
		// 80 kg × 6, then two rows saved empty (0 × 0) by an older build
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: [
				{ weight: 80, reps: 6 },
				{ weight: 0, reps: 0 },
				{ weight: 0, reps: 0 },
			],
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[82.5, "increase"],
				[75, "derived"],
				[67.5, "derived"],
			],
		);
	});

	test("a performance with only empty sets is calibration", () => {
		const targets = computeTargets({
			prescriptions: straight(8, 12),
			progressionRule: "all_sets",
			lastSets: [{ weight: 0, reps: 0 }],
		});
		assert.ok(targets.every((t) => t.reason === "calibration"));
		assert.ok(targets.every((t) => t.weight === null));
	});
});

// Stagnation and deload (docs/adr/0001-programs-as-data.md, "Note (2026-12-07): stagnation and deload")
const set = (weight: number, reps: number) => ({ weight, reps });
const one = (weight: number, reps: number) => [set(weight, reps)];
const topSet = (repMin: number, repMax: number): SetPrescription[] => [
	{ position: 1, repMin, repMax, loadRule: "none", loadValue: null },
];

describe("stagnates", () => {
	test("three sessions at one load all under the bottom of the range", () => {
		// 72,5 × 3 on 4-6, three times: the case that proposed 72,5 kg forever
		assert.equal(
			stagnates([one(72.5, 3), one(72.5, 3), one(72.5, 3)], 4),
			true,
		);
		// Under the bottom, even with a rep more in between (3, 2, 3 are all under 4)
		assert.equal(
			stagnates([one(72.5, 3), one(72.5, 2), one(72.5, 3)], 4),
			true,
		);
	});

	test("three sessions at one load without beating the one before", () => {
		assert.equal(stagnates([one(80, 5), one(80, 5), one(80, 5)], 4), true);
		assert.equal(stagnates([one(80, 4), one(80, 5), one(80, 5)], 4), true);
	});

	test("a rep more in the range is progress", () => {
		assert.equal(stagnates([one(80, 5), one(80, 4), one(80, 4)], 4), false);
		assert.equal(stagnates([one(80, 5), one(80, 5), one(80, 4)], 4), false);
	});

	test("reaching the bottom of the range once breaks the 'all missed' rule", () => {
		// 3, 4, 3 (newest first): the 4 reached the range and beat the 3 before it
		assert.equal(
			stagnates([one(72.5, 3), one(72.5, 4), one(72.5, 3)], 4),
			false,
		);
	});

	test("needs three performances", () => {
		assert.equal(stagnates([one(72.5, 3), one(72.5, 3)], 4), false);
		assert.equal(stagnates([], 4), false);
	});

	test("needs one load on the first set of all three", () => {
		assert.equal(stagnates([one(72.5, 3), one(75, 3), one(72.5, 3)], 4), false);
		// After a deload the newest session is lighter: never stagnation at once
		assert.equal(stagnates([one(65, 5), one(72.5, 3), one(72.5, 3)], 4), false);
	});

	test("only the last three count", () => {
		assert.equal(
			stagnates([one(72.5, 3), one(72.5, 3), one(72.5, 3), one(70, 6)], 4),
			true,
		);
		assert.equal(
			stagnates([one(72.5, 5), one(72.5, 3), one(72.5, 3), one(72.5, 3)], 4),
			false,
		);
	});

	test("a performance without a done set is no performance", () => {
		assert.equal(
			stagnates([one(72.5, 3), [set(72.5, 0)], one(72.5, 3)], 4),
			false,
		);
	});

	test("progress on a back-off set is progress", () => {
		const a = [set(80, 5), set(72.5, 7)];
		const b = [set(80, 5), set(72.5, 8)];
		assert.equal(stagnates([b, a, a], 4), false);
		assert.equal(stagnates([a, a, a], 4), true);
	});

	test("without a rep range, only the 'no progress' rule applies", () => {
		assert.equal(stagnates([one(50, 3), one(50, 3), one(50, 3)], null), true);
		assert.equal(stagnates([one(50, 3), one(50, 2), one(50, 3)], null), false);
	});
});

describe("deloadWeight", () => {
	test("about 10 % lighter, rounded down to the increment", () => {
		assert.equal(deloadWeight(72.5, 2.5), 65); // 65,25 → 65
		assert.equal(deloadWeight(100, 2.5), 90);
		assert.equal(deloadWeight(30, 2), 26); // 27 → 26
		assert.equal(deloadWeight(72.5, 2), 64); // 65,25 → 64
		assert.equal(deloadWeight(41, 1.25), 36.25); // 36,9 → 36,25
	});

	test("at least one increment off", () => {
		assert.equal(deloadWeight(20, 2.5), 17.5); // 18 → 17,5
		assert.equal(deloadWeight(10, 5), 5); // 9 → 5
		assert.equal(deloadWeight(12.5, 2.5), 10); // 11,25 → 10
	});

	test("never below one increment", () => {
		assert.equal(deloadWeight(5, 2.5), 2.5);
		assert.equal(deloadWeight(2.5, 2.5), null);
		assert.equal(deloadWeight(4, 2.5), null); // 3,6 → 2,5, but 4 − 2,5 = 1,5 → 0
		assert.equal(deloadWeight(0, 2.5), null);
	});

	test("rounding down survives floating point", () => {
		assert.equal(floorToIncrement(0.3, 0.1), 0.3);
		assert.equal(floorToIncrement(65.25, 2.5), 65);
		assert.equal(floorToIncrement(7.5, 2.5), 7.5);
	});
});

describe("computeTargets, stagnation and deload", () => {
	const stuck = {
		prescriptions: topSet(4, 6),
		progressionRule: "per_set" as const,
		lastSets: one(72.5, 3),
		earlierSets: [one(72.5, 3), one(72.5, 3)],
	};

	test("three sessions under the range: deload of about 10 %", () => {
		const [target] = computeTargets(stuck);
		assert.deepEqual([target.weight, target.reason], [65, "deload"]);
		assert.deepEqual([target.repMin, target.repMax], [4, 6]);
	});

	test("two sessions only: the same load again", () => {
		const [target] = computeTargets({ ...stuck, earlierSets: [one(72.5, 3)] });
		assert.deepEqual([target.weight, target.reason], [72.5, "repeat"]);
	});

	test("without the earlier sessions there is no stagnation", () => {
		const [target] = computeTargets({ ...stuck, earlierSets: undefined });
		assert.equal(target.reason, "repeat");
	});

	test("after the deload, the progression resumes", () => {
		// The deload was lifted: 65 × 5, then the last one is lighter than the two before
		const after = computeTargets({
			...stuck,
			lastSets: one(65, 5),
			earlierSets: [one(72.5, 3), one(72.5, 3)],
		});
		assert.deepEqual([after[0].weight, after[0].reason], [65, "repeat"]);
		const top = computeTargets({
			...stuck,
			lastSets: one(65, 6),
			earlierSets: [one(65, 5), one(72.5, 3)],
		});
		assert.deepEqual([top[0].weight, top[0].reason], [67.5, "increase"]);
	});

	test("a deload ignored is proposed again", () => {
		const [target] = computeTargets({
			...stuck,
			earlierSets: [one(72.5, 3), one(72.5, 3), one(72.5, 3)],
		});
		assert.equal(target.reason, "deload");
	});

	test("an increase always wins: the top of the range three times is not a stall", () => {
		const [target] = computeTargets({
			...stuck,
			lastSets: one(80, 6),
			earlierSets: [one(80, 6), one(80, 6)],
		});
		assert.deepEqual([target.weight, target.reason], [82.5, "increase"]);
	});

	test("manual progression is never deloaded", () => {
		const [target] = computeTargets({ ...stuck, progressionRule: "manual" });
		assert.deepEqual([target.weight, target.reason], [72.5, "repeat"]);
	});

	test("top set and back-off sets: each set that would repeat is deloaded", () => {
		const last = [set(80, 3), set(72.5, 6), set(65, 10)];
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: last,
			earlierSets: [last, last],
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[70, "deload"], // 80 × 0,9 = 72, rounded down to 70
				[65, "deload"], // 72,5 × 0,9 = 65,25
				[67.5, "increase"], // reached the top of 8-10: keeps its increase
			],
		);
	});

	test("a set without history is derived from the deloaded set", () => {
		const targets = computeTargets({
			prescriptions: topSetAndBackOffs,
			progressionRule: "per_set",
			lastSets: one(80, 3),
			earlierSets: [one(80, 3), one(80, 3)],
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[70, "deload"],
				[62.5, "derived"], // 70 × 0,9 = 63 → 62,5 (a load rule rounds to the closest)
				[57.5, "derived"], // 62,5 × 0,9 = 56,25 → 57,5
			],
		);
	});

	test("straight sets, all sets rule: the whole slot is deloaded", () => {
		const last = [set(60, 7), set(60, 6), set(60, 6)];
		const targets = computeTargets({
			prescriptions: straight(8, 12),
			progressionRule: "all_sets",
			lastSets: last,
			earlierSets: [last, last],
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.reason]),
			[
				[52.5, "deload"], // 54 → 52,5
				[52.5, "deload"],
				[52.5, "deload"],
			],
		);
	});

	test("the movement's increment rounds the deload", () => {
		const [target] = computeTargets({
			...stuck,
			increment: 2,
			lastSets: one(30, 3),
			earlierSets: [one(30, 3), one(30, 3)],
		});
		assert.deepEqual([target.weight, target.reason], [26, "deload"]);
	});

	test("unilateral: the history the engine reads has one set per pair, so it deloads the same way", () => {
		// performanceHistory keeps the left side (lib/progression/history.test.ts)
		const [target] = computeTargets({
			...stuck,
			lastSets: one(20, 5),
			earlierSets: [one(20, 5), one(20, 5)],
			increment: 2,
		});
		assert.deepEqual([target.weight, target.reason], [18, "deload"]);
	});

	test("body weight plus load: the added load is deloaded", () => {
		const [target] = computeTargets({
			...stuck,
			lastSets: one(10, 3),
			earlierSets: [one(10, 3), one(10, 3)],
		});
		assert.deepEqual([target.weight, target.reason], [7.5, "deload"]);
	});

	test("body weight plus load at its first increment: the target stays, said stalled", () => {
		const [target] = computeTargets({
			...stuck,
			lastSets: one(2.5, 3),
			earlierSets: [one(2.5, 3), one(2.5, 3)],
		});
		assert.deepEqual([target.weight, target.reason], [2.5, "stalled"]);
	});

	test("without a load: no load to lower, the reps target stays and says why", () => {
		const targets = computeTargets({
			prescriptions: straight(8, 12, 2),
			progressionRule: "per_set",
			lastSets: [set(0, 6), set(0, 5)],
			earlierSets: [
				[set(0, 6), set(0, 5)],
				[set(0, 6), set(0, 5)],
			],
			noLoad: true,
		});
		assert.deepEqual(
			targets.map((t) => [t.weight, t.repMin, t.repMax, t.reason]),
			[
				[null, 8, 12, "stalled"],
				[null, 8, 12, "stalled"],
			],
		);
	});

	test("timed sets: seconds are never a load to lower", () => {
		const [target] = computeTargets({
			prescriptions: topSet(30, 45),
			progressionRule: "per_set",
			lastSets: one(10, 25),
			earlierSets: [one(10, 25), one(10, 25)],
			timed: true,
		});
		assert.deepEqual([target.weight, target.reason], [10, "stalled"]);
	});

	test("assisted: a lighter help would be harder, the target stays", () => {
		const [target] = computeTargets({ ...stuck, assisted: true });
		assert.deepEqual([target.weight, target.reason], [72.5, "stalled"]);
	});

	test("superset: each slot reads its own history", () => {
		const a = computeTargets({ ...stuck });
		const b = computeTargets({
			...stuck,
			lastSets: one(40, 5),
			earlierSets: [one(40, 4), one(40, 4)],
		});
		assert.equal(a[0].reason, "deload");
		assert.equal(b[0].reason, "repeat");
	});

	test("an alternative has its own history: stuck on the original says nothing of the alternative", () => {
		// The guided session reads the performances of the movement done (lib/session/use-guided-session.ts)
		const alternative = computeTargets({
			...stuck,
			lastSets: one(50, 5),
			earlierSets: [],
		});
		assert.deepEqual(
			[alternative[0].weight, alternative[0].reason],
			[50, "repeat"],
		);
	});

	test("the reason kept with a logged set is one the database accepts", () => {
		assert.equal(storedReason("deload"), "derived");
		assert.equal(storedReason("stalled"), "repeat");
		assert.equal(storedReason("increase"), "increase");
		assert.equal(storedReason("calibration"), "calibration");
	});
});
