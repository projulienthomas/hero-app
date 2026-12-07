// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	applyEditedSets,
	lastPerformedSets,
	numberedWorkingSets,
	parseSetNumber,
	readTypedSets,
	bodyWeightProblem,
	countProblem,
	loadProblem,
	type StoredSet,
} from "./logged-sets.ts";

const set = (
	set_order: number,
	kind: string,
	weight: number,
	reps: number,
	extra: Partial<StoredSet> = {},
): StoredSet => ({
	set_order,
	kind,
	weight,
	reps,
	side: null,
	duration_seconds: null,
	...extra,
});

test("warm-ups, finishers and targets survive an edit of the working sets", () => {
	const stored = [
		set(1, "warmup", 20, 8),
		set(2, "working", 60, 8, { target_weight: 60, target_reason: "repeat" }),
		set(3, "working", 60, 7),
		set(4, "drop", 50, 6),
	];
	const result = applyEditedSets(
		stored,
		[
			{ weight: 62.5, count: 8 },
			{ weight: 60, count: 8 },
		],
		"reps",
	);
	assert.deepEqual(
		result.map((s) => [s.kind, s.weight, s.reps]),
		[
			["warmup", 20, 8],
			["working", 62.5, 8],
			["working", 60, 8],
			["drop", 50, 6],
		],
	);
	assert.equal(result[1].target_reason, "repeat");
});

test("a unilateral pair takes one edited value for both sides", () => {
	const stored = [
		set(1, "working", 16, 10, { side: "left" }),
		set(2, "working", 16, 10, { side: "right" }),
	];
	const result = applyEditedSets(stored, [{ weight: 18, count: 9 }], "reps");
	assert.deepEqual(
		result.map((s) => [s.side, s.weight, s.reps]),
		[
			["left", 18, 9],
			["right", 18, 9],
		],
	);
});

test("timed sets keep seconds; sets can be added or removed", () => {
	const stored = [
		set(1, "working", 0, 0, { duration_seconds: 45 }),
		set(2, "working", 0, 0, { duration_seconds: 40 }),
	];
	const fewer = applyEditedSets(stored, [{ weight: 0, count: 50 }], "duration");
	assert.deepEqual(
		fewer.map((s) => [s.reps, s.duration_seconds]),
		[[0, 50]],
	);
	const emptyRow = applyEditedSets(
		stored,
		[
			{ weight: 0, count: 45 },
			{ weight: 0, count: 40 },
			{ weight: 0, count: 0 },
		],
		"duration",
	);
	assert.equal(emptyRow.length, 2, "an empty form row is not a new set");
	const more = applyEditedSets(
		stored,
		[
			{ weight: 0, count: 50 },
			{ weight: 0, count: 45 },
			{ weight: 5, count: 30 },
		],
		"duration",
	);
	assert.deepEqual(
		more.map((s) => [s.kind, s.weight, s.duration_seconds]),
		[
			["working", 0, 50],
			["working", 0, 45],
			["working", 5, 30],
		],
	);
});

test("a working set whose reps were cleared in the edit is dropped", () => {
	const stored = [
		set(1, "warmup", 20, 8),
		set(2, "working", 60, 8),
		set(3, "working", 60, 7),
		set(4, "working", 0, 0),
	];
	const result = applyEditedSets(
		stored,
		[
			{ weight: 60, count: 8 },
			{ weight: 60, count: 0 },
			{ weight: 0, count: 0 },
		],
		"reps",
	);
	assert.deepEqual(
		result.map((s) => [s.kind, s.weight, s.reps]),
		[
			["warmup", 20, 8],
			["working", 60, 8],
		],
	);
});

test("set numbers are read with a comma or a point; anything else is refused", () => {
	assert.equal(parseSetNumber("12,5"), 12.5);
	assert.equal(parseSetNumber(" 12.5 "), 12.5);
	assert.equal(parseSetNumber(""), 0);
	assert.ok(Number.isNaN(parseSetNumber("-5")));
	assert.ok(Number.isNaN(parseSetNumber("1,2,3")));
	assert.ok(Number.isNaN(parseSetNumber("abc")));
	assert.ok(Number.isNaN(parseSetNumber("12abc")));
	assert.ok(Number.isNaN(parseSetNumber(",")));
});

test("rows left without reps are counted out, an unreadable value is an error", () => {
	const read = readTypedSets([
		{ count: "10", weight: "12,5" },
		{ count: "", weight: "12,5" },
		{ count: "0", weight: "" },
	]);
	assert.equal(read.error, null);
	assert.equal(read.performed, 1);
	assert.deepEqual(read.sets, [
		{ count: 10, weight: 12.5 },
		{ count: 0, weight: 12.5 },
		{ count: 0, weight: 0 },
	]);
	const noLoad = readTypedSets([{ count: "30", weight: "oops" }], true);
	assert.deepEqual(noLoad.sets, [{ count: 30, weight: 0 }]);
	// A load left in the form from another movement is not saved on a movement without one
	assert.deepEqual(readTypedSets([{ count: "8", weight: "60" }], true).sets, [
		{ count: 8, weight: 0 },
	]);
	const invalid = readTypedSets([
		{ count: "8", weight: "60" },
		{ count: "8", weight: "-60" },
	]);
	assert.equal(invalid.sets, null);
	assert.match(invalid.error ?? "", /^Série 2/);
});

test("the sets to beat leave out warm-ups, right sides and rows saved without reps", () => {
	const sets = [
		set(1, "warmup", 20, 8),
		set(2, "working", 0, 0),
		set(3, "working", 60, 8, { side: "left" }),
		set(4, "working", 60, 8, { side: "right" }),
		set(5, "working", 0, 0, { duration_seconds: 30 }),
	] as Parameters<typeof lastPerformedSets>[0];
	assert.deepEqual(lastPerformedSets(sets), [
		{ weight: 60, count: 8 },
		{ weight: 0, count: 30 },
	]);
	assert.deepEqual(lastPerformedSets([set(1, "working", 0, 0)] as never), []);
});

test("a session numbers its shown sets from 1, both sides of a set alike", () => {
	const numbered = numberedWorkingSets([
		set(3, "working", 60, 8, { side: "left" }),
		set(1, "working", 0, 0),
		set(2, "warmup", 20, 8),
		set(4, "working", 60, 8, { side: "right" }),
		set(5, "working", 0, 0, { duration_seconds: 30 }),
	]);
	assert.deepEqual(
		numbered.map((s) => [s.set_order, s.number]),
		[
			[3, 1],
			[4, 1],
			[5, 2],
		],
	);
});

test("reps, seconds and loads are bounded, with a French message on the field", () => {
	const read = (count: string, weight: string, measure?: "reps" | "duration") =>
		readTypedSets([{ count, weight }], false, measure);
	assert.equal(read("200", "1000").error, null);
	assert.equal(read("1", "0").error, null);
	assert.deepEqual(read("1010", "60").problem, {
		row: 0,
		field: "count",
		message: "Série 1 : entre 1 et 200 reps.",
	});
	assert.equal(read("7200", "0", "duration").error, null);
	assert.equal(
		read("7201", "0", "duration").error,
		"Série 1 : entre 1 et 7 200 secondes.",
	);
	assert.equal(
		read("12,5", "60").error,
		"Série 1 : un nombre entier de reps, par exemple 12.",
	);
	assert.deepEqual(read("8", "1000,5").problem?.field, "weight");
	assert.equal(
		read("8", "1000,5").error,
		"Série 1 : une charge entre 0 et 1 000 kg.",
	);
	assert.equal(read("8", "12,25").error, null);
	assert.equal(
		read("8", "12,125").error,
		"Série 1 : deux décimales au plus, par exemple 12,25.",
	);
	// The problem names its row
	const second = readTypedSets([
		{ count: "8", weight: "60" },
		{ count: "8", weight: "6000" },
	]);
	assert.deepEqual([second.problem?.row, second.problem?.field], [1, "weight"]);
	// A row without reps is not a set: only its values must be readable
	assert.equal(readTypedSets([{ count: "", weight: "6000" }]).error, null);
	assert.match(
		readTypedSets([{ count: "", weight: "x" }]).error ?? "",
		/^Série 1/,
	);
	// Without a load, the load column is never checked
	assert.equal(
		readTypedSets([{ count: "10", weight: "6000" }], true).error,
		null,
	);
});

test("a set being logged needs at least one rep; floating point loads are not refused", () => {
	assert.equal(countProblem(0), null);
	assert.equal(countProblem(0, "reps", true), "entre 1 et 200 reps.");
	assert.equal(countProblem(201, "duration"), null);
	assert.equal(loadProblem(72.5), null);
	assert.equal(loadProblem(0.1 + 0.2), null);
	assert.equal(loadProblem(1000), null);
	assert.ok(loadProblem(1000.01));
	assert.ok(loadProblem(Number.NaN));
});

test("the session's body weight: 20 to 400 kg, empty is allowed", () => {
	assert.equal(bodyWeightProblem(""), null);
	assert.equal(bodyWeightProblem("72,5"), null);
	assert.equal(bodyWeightProblem("20"), null);
	assert.equal(bodyWeightProblem("400"), null);
	assert.equal(bodyWeightProblem("19,9"), "Un poids entre 20 et 400 kg.");
	assert.equal(bodyWeightProblem("4000"), "Un poids entre 20 et 400 kg.");
	assert.equal(
		bodyWeightProblem("72,555"),
		"Deux décimales au plus, par exemple 72,25.",
	);
	assert.equal(
		bodyWeightProblem("-70"),
		"Saisis ton poids en kilos, par exemple 72,5.",
	);
});

test("a stored value outside the limits, unchanged, never blocks a save", () => {
	// Imported or older rows: 300 reps, a load with three decimals
	const loaded = [
		{ count: "300", weight: "60" },
		{ count: "8", weight: "72,125" },
	];
	const kept = readTypedSets(loaded, false, "reps", loaded);
	assert.equal(kept.error, null);
	assert.deepEqual(kept.sets, [
		{ count: 300, weight: 60 },
		{ count: 8, weight: 72.125 },
	]);
	// A value the user changed is checked, on that field only
	const changed = readTypedSets(
		[
			{ count: "300", weight: "60" },
			{ count: "8", weight: "72,375" },
		],
		false,
		"reps",
		loaded,
	);
	assert.equal(changed.problem?.row, 1);
	assert.equal(changed.problem?.field, "weight");
	assert.equal(
		readTypedSets([{ count: "250", weight: "60" }], false, "reps", loaded)
			.problem?.field,
		"count",
	);
	// A row added after the loaded ones is new: checked
	assert.equal(
		readTypedSets(
			[...loaded, { count: "300", weight: "60" }],
			false,
			"reps",
			loaded,
		).problem?.row,
		2,
	);
});

test("a stored body weight outside the limits, unchanged, never blocks finishing", () => {
	assert.equal(bodyWeightProblem("15", "15"), null);
	assert.equal(bodyWeightProblem("72,125", "72,125"), null);
	assert.notEqual(bodyWeightProblem("15", "72,5"), null);
	assert.notEqual(bodyWeightProblem("15"), null);
});
