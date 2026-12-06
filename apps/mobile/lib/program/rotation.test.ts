import assert from "node:assert/strict";
import { test } from "node:test";

import {
	activeProgramFirst,
	activeProgramOf,
	currentPrograms,
	lastSessionByDay,
	nextProgramDay,
	sessionPrograms,
} from "./rotation.ts";

const days = [
	{ id: "b", position: 2 },
	{ id: "a", position: 1 },
	{ id: "c", position: 3 },
];

test("no session yet: the first day", () => {
	assert.equal(nextProgramDay(days, []), "a");
});

test("the day after the last one done", () => {
	const sessions = [
		{ program_day_id: "a", date_session: "2026-10-12T10:00:00Z" },
		{ program_day_id: "b", date_session: "2026-10-14T10:00:00Z" },
	];
	assert.equal(nextProgramDay(days, sessions), "c");
});

test("wraps around after the last day", () => {
	const sessions = [
		{ program_day_id: "c", date_session: "2026-10-16T10:00:00Z" },
		{ program_day_id: "a", date_session: "2026-10-12T10:00:00Z" },
	];
	assert.equal(nextProgramDay(days, sessions), "a");
});

test("a day redone out of order sets the rotation", () => {
	// a, b, then a again: b comes next
	const sessions = [
		{ program_day_id: "a", date_session: "2026-10-12T10:00:00Z" },
		{ program_day_id: "b", date_session: "2026-10-14T10:00:00Z" },
		{ program_day_id: "a", date_session: "2026-10-16T10:00:00Z" },
	];
	assert.equal(nextProgramDay(days, sessions), "b");
});

test("free sessions and other programs' days are ignored", () => {
	const sessions = [
		{ program_day_id: "a", date_session: "2026-10-12T10:00:00Z" },
		{ program_day_id: null, date_session: "2026-10-15T10:00:00Z" },
		{ program_day_id: "other", date_session: "2026-10-16T10:00:00Z" },
	];
	assert.equal(nextProgramDay(days, sessions), "b");
});

test("no day: no suggestion", () => {
	assert.equal(nextProgramDay([], []), null);
});

test("last date per day compares dates, not strings", () => {
	const latest = lastSessionByDay(days, [
		{ program_day_id: "a", date_session: "2026-10-12T23:30:00+02:00" },
		{ program_day_id: "a", date_session: "2026-10-12T22:00:00Z" },
	]);
	assert.equal(latest.get("a"), "2026-10-12T22:00:00Z");
});

test("the next day compares dates across time zones", () => {
	// 23:30+02:00 is 21:30Z, before 22:00Z
	const sessions = [
		{ program_day_id: "b", date_session: "2026-10-12T23:30:00+02:00" },
		{ program_day_id: "a", date_session: "2026-10-12T22:00:00Z" },
	];
	assert.equal(nextProgramDay(days, sessions), "b");
});

test("two programs side by side each keep their own next day", () => {
	const first = [
		{ id: "a", position: 1 },
		{ id: "b", position: 2 },
		{ id: "c", position: 3 },
	];
	const second = [
		{ id: "x", position: 1 },
		{ id: "y", position: 2 },
	];
	// Sessions of both programs, interleaved, as the server returns them for the account
	const sessions = [
		{ program_day_id: "a", date_session: "2026-10-12T08:00:00Z" },
		{ program_day_id: "x", date_session: "2026-10-12T18:00:00Z" },
		{ program_day_id: "b", date_session: "2026-10-14T08:00:00Z" },
		{ program_day_id: "y", date_session: "2026-10-15T18:00:00Z" },
		{ program_day_id: "x", date_session: "2026-10-16T18:00:00Z" },
	];
	assert.equal(nextProgramDay(first, sessions), "c");
	assert.equal(nextProgramDay(second, sessions), "y");
	// The other program's last session does not show on this one's days
	assert.deepEqual([...lastSessionByDay(first, sessions).keys()], ["a", "b"]);
});

test("a program never done starts at its first day, whatever the other one did", () => {
	const second = [
		{ id: "y", position: 2 },
		{ id: "x", position: 1 },
	];
	const sessions = [
		{ program_day_id: "c", date_session: "2026-10-16T10:00:00Z" },
	];
	assert.equal(nextProgramDay(second, sessions), "x");
});

test("the active program comes first, the others from the oldest", () => {
	const programs = [
		{ id: "p3", created_at: "2026-11-01T10:00:00Z" },
		{ id: "p1", created_at: "2026-09-01T10:00:00Z" },
		{ id: "p2", created_at: "2026-10-01T10:00:00Z" },
	];
	assert.deepEqual(
		activeProgramFirst(programs, "p2").map((p) => p.id),
		["p2", "p1", "p3"],
	);
	// No active program (it was deleted on another phone): by age only
	assert.deepEqual(
		activeProgramFirst(programs, null).map((p) => p.id),
		["p1", "p2", "p3"],
	);
	// The list given is not reordered in place
	assert.equal(programs[0].id, "p3");
});

const listed = [
	{
		id: "c",
		name: "Programme C",
		created_at: "2026-03-01T00:00:00Z",
		archived_at: null,
	},
	{
		id: "a",
		name: "Programme A",
		created_at: "2026-01-01T00:00:00Z",
		archived_at: "2026-04-01T00:00:00Z",
	},
	{
		id: "b",
		name: "Programme B",
		created_at: "2026-02-01T00:00:00Z",
		archived_at: null,
	},
	{ id: "d", name: "Programme D", created_at: "2026-04-01T00:00:00Z" },
];

test("archived programs come last, the active one first", () => {
	assert.deepEqual(
		activeProgramFirst(listed, "c").map((p) => p.id),
		["c", "b", "d", "a"],
	);
	assert.deepEqual(
		activeProgramFirst(listed, null).map((p) => p.id),
		["b", "c", "d", "a"],
	);
});

test("current programs: not archived, oldest first (a list without the column is current)", () => {
	assert.deepEqual(
		currentPrograms(listed).map((p) => p.id),
		["b", "c", "d"],
	);
});

test("the active program: the profile's, else the oldest current one, else none", () => {
	assert.equal(activeProgramOf(listed, "c")?.id, "c");
	// An archived program is never the active one
	assert.equal(activeProgramOf(listed, "a")?.id, "b");
	assert.equal(activeProgramOf(listed, null)?.id, "b");
	assert.equal(activeProgramOf(listed, "unknown")?.id, "b");
	assert.equal(activeProgramOf([listed[1]], "a"), null);
	assert.equal(activeProgramOf([], null), null);
});

test("the new session sheet: the active program, then the other current ones, never an archived one", () => {
	const withActive = sessionPrograms(listed, "d");
	assert.equal(withActive.active?.id, "d");
	assert.deepEqual(
		withActive.others.map((p) => p.id),
		["b", "c"],
	);
	// No active program (or an archived one): every current program is listed
	for (const activeId of [null, "a"]) {
		const without = sessionPrograms(listed, activeId);
		assert.equal(without.active, null);
		assert.deepEqual(
			without.others.map((p) => p.id),
			["b", "c", "d"],
		);
	}
});
