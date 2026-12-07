// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import type { LoggedSet } from "../queries/types.ts";
import { newestFirst, newestOf, performanceHistory } from "./history.ts";

const working = (
	set_order: number,
	weight: number,
	reps: number,
	extra: Partial<LoggedSet> = {},
): LoggedSet => ({
	set_order,
	weight,
	reps,
	kind: "working",
	side: null,
	duration_seconds: null,
	...extra,
});

const row = (
	id: string,
	date: string | null,
	createdAt: string,
	sets: LoggedSet[] = [working(1, 60, 5)],
) => ({
	id,
	created_at: createdAt,
	sessions: date ? { date_session: date } : null,
	logged_sets: sets,
});

test("a session logged late for an earlier day is not the newest performance", () => {
	const monday = row("monday", "2026-11-30T18:00:00Z", "2026-11-30T19:00:00Z");
	const wednesday = row(
		"wednesday",
		"2026-12-02T18:00:00Z",
		"2026-12-02T19:00:00Z",
	);
	// Tuesday's session typed in on Thursday, after Wednesday's
	const tuesday = row(
		"tuesday",
		"2026-12-01T18:00:00Z",
		"2026-12-03T09:00:00Z",
	);
	assert.deepEqual(
		newestFirst([monday, tuesday, wednesday]).map((r) => r.id),
		["wednesday", "tuesday", "monday"],
	);
});

test("two exercises of one session: the one recorded last comes first", () => {
	const a = row("a", "2026-12-02T18:00:00Z", "2026-12-02T18:10:00Z");
	const b = row("b", "2026-12-02T18:00:00Z", "2026-12-02T18:40:00Z");
	assert.deepEqual(
		newestFirst([a, b]).map((r) => r.id),
		["b", "a"],
	);
});

test("an exercise without a session is placed by when it was recorded", () => {
	const loose = row("loose", null, "2026-12-01T12:00:00Z");
	const before = row("before", "2026-11-30T18:00:00Z", "2026-11-30T19:00:00Z");
	const after = row("after", "2026-12-02T18:00:00Z", "2026-12-02T19:00:00Z");
	assert.deepEqual(
		newestFirst([before, after, loose]).map((r) => r.id),
		["after", "loose", "before"],
	);
});

test("an exercise without a session newer than three sessions is kept among the newest", () => {
	// Read apart: the three newest in a session, and the newest without one
	const dated = [
		row("s3", "2026-11-28T18:00:00Z", "2026-11-28T19:00:00Z"),
		row("s2", "2026-11-26T18:00:00Z", "2026-11-26T19:00:00Z"),
		row("s1", "2026-11-24T18:00:00Z", "2026-11-24T19:00:00Z"),
	];
	const undated = [
		row("loose", null, "2026-12-01T12:00:00Z"),
		row("old", null, "2026-11-01T12:00:00Z"),
	];
	assert.deepEqual(
		newestOf(dated, undated, 3).map((r) => r.id),
		["loose", "s3", "s2"],
	);
});

test("history: working sets in order, a unilateral pair once, timed sets as seconds", () => {
	const unilateral = row(
		"uni",
		"2026-12-02T18:00:00Z",
		"2026-12-02T19:00:00Z",
		[
			working(4, 20, 6, { side: "right" }),
			working(3, 20, 6, { side: "left" }),
			working(2, 20, 7, { side: "right" }),
			working(1, 20, 7, { side: "left" }),
			{ ...working(0, 10, 10), kind: "warmup" },
			{ ...working(5, 15, 8), kind: "drop" },
		],
	);
	const timed = row("timed", "2026-11-30T18:00:00Z", "2026-11-30T19:00:00Z", [
		working(1, 0, 0, { duration_seconds: 40 }),
	]);
	assert.deepEqual(performanceHistory([timed, unilateral]), [
		[
			{ weight: 20, reps: 7 },
			{ weight: 20, reps: 6 },
		],
		[{ weight: 0, reps: 40 }],
	]);
});

test("history: a unilateral exercise done on the right side only reads that side", () => {
	const rightOnly = row(
		"right",
		"2026-12-02T18:00:00Z",
		"2026-12-02T19:00:00Z",
		[
			working(1, 20, 0, { side: "left" }),
			working(2, 20, 8, { side: "right" }),
			working(3, 20, 0, { side: "left" }),
			working(4, 20, 7, { side: "right" }),
		],
	);
	assert.deepEqual(performanceHistory([rightOnly]), [
		[
			{ weight: 20, reps: 8 },
			{ weight: 20, reps: 7 },
		],
	]);
});
