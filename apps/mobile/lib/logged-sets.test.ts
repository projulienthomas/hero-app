// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	applyEditedSets,
	lastPerformedSets,
	numberedWorkingSets,
	parseSetNumber,
	readTypedSets,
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
