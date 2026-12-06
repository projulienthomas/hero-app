// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { movementStats } from "./movement-stats.ts";

const item = (sessionId: string, date: string, sets: [number, number][]) => ({
	sessionId,
	date,
	sets: sets.map(([weight, count]) => ({ weight, count })),
});

test("loads in the order of the sessions, empty sets and warm-up only exercises left out", () => {
	const stats = movementStats(
		[
			item("b", "2026-10-09", [
				[60, 6],
				[50, 8],
			]),
			item("a", "2026-10-02", [
				[55, 6],
				[50, 8],
				[0, 0],
			]),
			item("c", "2026-10-16", []),
			item("c", "2026-10-16", [[62.5, 6]]),
		],
		"reps",
	);
	assert.equal(stats.metric, "load");
	assert.deepEqual(stats.points, [
		{ date: "2026-10-02", values: [55, 50] },
		{ date: "2026-10-09", values: [60, 50] },
		{ date: "2026-10-16", values: [62.5] },
	]);
	assert.equal(stats.sessions, 3);
	assert.equal(stats.setCount, 2);
	assert.equal(stats.max, 62.5);
	assert.equal(stats.min, 50);
});

test("two exercises of one session count one session", () => {
	const stats = movementStats(
		[item("a", "2026-12-06", [[70, 6]]), item("a", "2026-12-06", [[72.5, 3]])],
		"reps",
	);
	assert.equal(stats.sessions, 1);
	assert.equal(stats.points.length, 2);
});

test("a timed movement without load draws its seconds, a body weight one its reps", () => {
	const plank = movementStats(
		[
			item("a", "2026-12-05", [
				[0, 55],
				[0, 45],
			]),
			item("b", "2026-12-07", [[0, 50]]),
		],
		"duration",
	);
	assert.equal(plank.metric, "seconds");
	assert.equal(plank.max, 55);
	assert.equal(plank.min, 45);
	const pullUps = movementStats([item("a", "2026-12-05", [[0, 8]])], "reps");
	assert.equal(pullUps.metric, "reps");
	assert.equal(pullUps.max, 8);
});

test("body weight sets of a weighted movement are left out of the load summary", () => {
	const stats = movementStats(
		[
			item("a", "2026-10-02", [
				[5, 6],
				[0, 8],
			]),
		],
		"reps",
	);
	assert.equal(stats.metric, "load");
	assert.equal(stats.min, 5);
	assert.equal(stats.max, 5);
});

test("nothing done: no point and no summary", () => {
	const stats = movementStats([item("a", "2026-10-02", [[0, 0]])], "reps");
	assert.equal(stats.points.length, 0);
	assert.equal(stats.sessions, 0);
	assert.equal(stats.max, null);
	assert.equal(stats.setCount, 0);
});
