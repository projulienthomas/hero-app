import assert from "node:assert/strict";
import { test } from "node:test";

import { dayRange } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import {
	availabilityText,
	cadenceText,
	dayRing,
	dueToday,
	weekTarget,
} from "./cadence.ts";
import {
	activeDays,
	sessionFacts,
	type ActiveDay,
	type SessionFact,
	type SessionRow,
} from "./model.ts";
import {
	activeDayCount,
	adherence,
	dayStatuses,
	streak,
	weeklyActiveDays,
} from "./streaks.ts";

// Every moment is built from local clock times: the tests mean the same thing in UTC, Paris and
// Auckland (CI runs them in the three). June has no daylight saving change in any of them.
const local = (
	year: number,
	month: number,
	day: number,
	hour = 12,
	minute = 0,
) => new Date(year, month - 1, day, hour, minute);

let nextId = 0;
function row(
	dayId: string | null,
	at: Date,
	options: { done?: boolean; endedAt?: Date | null } = {},
): SessionRow {
	nextId += 1;
	return {
		id: `s${nextId}`,
		program_day_id: dayId,
		date_session: at.toISOString(),
		ended_at:
			options.endedAt === undefined
				? null
				: options.endedAt && options.endedAt.toISOString(),
		is_done: options.done ?? true,
	};
}

function day(overrides: Partial<ActiveDay> & { id: string }): ActiveDay {
	return {
		name: overrides.id,
		programId: "p",
		programName: "Programme A",
		cadence: "free",
		count: null,
		minGapHours: null,
		activeSince: null,
		...overrides,
	};
}

const twice = day({ id: "j1", name: "Jour 1", cadence: "per_day", count: 2 });
const thrice = day({ id: "j2", name: "Jour 2", cadence: "per_week", count: 3 });

function indicator(overrides: Partial<Indicator> & { id: string }): Indicator {
	return {
		name: overrides.id,
		kind: "scale",
		min_value: 0,
		max_value: 10,
		unit: null,
		choices: [],
		group_name: null,
		cadence: "daily",
		lower_is_better: null,
		position: 0,
		archived_at: null,
		pinned: false,
		...overrides,
	};
}

const entry = (id: string, date: string): Entry => ({
	indicator_id: id,
	entry_date: date,
	value_number: 1,
	value_text: null,
});

// Model ---------------------------------------------------------------------------------------------

test("a session is on the local day it started, done or not", () => {
	const [done, started] = sessionFacts([
		row("j1", local(2026, 6, 10, 23, 30), {
			endedAt: local(2026, 6, 11, 0, 15),
		}),
		row("j1", local(2026, 6, 10, 8), { done: false }),
	]);
	assert.equal(done.day, "2026-06-10");
	// It counts from its end
	assert.equal(done.at, local(2026, 6, 11, 0, 15).getTime());
	assert.equal(done.done, true);
	assert.equal(started.at, local(2026, 6, 10, 8).getTime());
	assert.equal(started.done, false);
});

test("a session at 23:30 stays on its day, daylight saving week included", () => {
	// 29 March: summer time starts in Paris; 5 April: winter time starts in Auckland
	for (const date of [local(2026, 3, 29, 23, 30), local(2026, 4, 5, 23, 30)]) {
		const [fact] = sessionFacts([row("j1", date)]);
		assert.equal(
			fact.day,
			`2026-0${date.getMonth() + 1}-${String(date.getDate()).padStart(2, "0")}`,
		);
	}
	const statuses = dayStatuses(
		"2026-03-23",
		"2026-04-05",
		sessionFacts([
			row("j1", local(2026, 3, 29, 23, 30)),
			row("j1", local(2026, 3, 30, 0, 30)),
		]),
		[],
		[],
	);
	assert.equal(statuses.length, 14);
	assert.deepEqual(
		statuses.filter((s) => s.active).map((s) => s.day),
		["2026-03-29", "2026-03-30"],
	);
});

test("program days carry their cadence, a free day has no count", () => {
	const days = activeDays([
		{
			id: "p",
			name: "Programme A",
			program_days: [
				{
					id: "b",
					name: "Jour 2",
					position: 2,
					cadence: "free",
					cadence_count: null,
					min_gap_hours: 48,
				},
				{
					id: "a",
					name: "Jour 1",
					position: 1,
					cadence: "per_day",
					cadence_count: 2,
					min_gap_hours: null,
				},
			],
		},
	]);
	assert.deepEqual(
		days.map((d) => [d.id, d.cadence, d.count, d.minGapHours, d.programName]),
		[
			["a", "per_day", 2, null, "Programme A"],
			["b", "free", null, 48, "Programme A"],
		],
	);
});

// Cadence -------------------------------------------------------------------------------------------

test("a day twice a day: 0, 1, 2 then 3 sessions", () => {
	const now = local(2026, 6, 10, 20);
	const sessions: SessionRow[] = [];
	const expected = [
		["due", 0],
		["due", 1],
		["done", 2],
		["done", 3],
	] as const;
	for (const [status, count] of expected) {
		const [item] = dueToday([twice], sessionFacts(sessions), now);
		assert.equal(item.status, status);
		assert.equal(item.doneToday, count);
		assert.equal(item.targetToday, 2);
		assert.equal(item.targetWeek, null);
		sessions.push(row("j1", local(2026, 6, 10, 8 + count)));
	}
	// Yesterday's sessions and sessions not finished do not count today
	const [item] = dueToday(
		[twice],
		sessionFacts([
			row("j1", local(2026, 6, 9, 10)),
			row("j1", local(2026, 6, 10, 9), { done: false }),
		]),
		now,
	);
	assert.equal(item.doneToday, 0);
	assert.equal(item.inProgressId !== null, true);
});

test("a free day is not listed", () => {
	assert.deepEqual(
		dueToday([day({ id: "free", minGapHours: 48 })], [], local(2026, 6, 10)),
		[],
	);
});

test("a day three times a week, Monday to Sunday", () => {
	// 8 June 2026 is a Monday
	const sessions = sessionFacts([
		row("j2", local(2026, 6, 7)), // the Sunday before: last week
		row("j2", local(2026, 6, 8)),
		row("j2", local(2026, 6, 10)),
	]);
	const [wednesday] = dueToday([thrice], sessions, local(2026, 6, 10, 20));
	assert.equal(wednesday.status, "due");
	assert.equal(wednesday.doneWeek, 2);
	assert.equal(wednesday.targetWeek, 3);
	const full = sessionFacts([
		...[8, 10, 12].map((d) => row("j2", local(2026, 6, d))),
	]);
	const [friday] = dueToday([thrice], full, local(2026, 6, 12, 20));
	assert.equal(friday.status, "week_done");
	// A new week starts from zero
	const [monday] = dueToday([thrice], full, local(2026, 6, 15, 8));
	assert.equal(monday.status, "due");
	assert.equal(monday.doneWeek, 0);
});

test("a day that becomes active on a Thursday expects its share of the week", () => {
	// Thursday 11 June: 4 days of 7 left, 3 × 4 / 7 rounded up is 2
	assert.equal(weekTarget(3, "2026-06-11", "2026-06-12"), 2);
	assert.equal(weekTarget(3, "2026-06-08", "2026-06-12"), 3);
	assert.equal(weekTarget(3, null, "2026-06-12"), 3);
	// The next week expects the full count again
	assert.equal(weekTarget(3, "2026-06-11", "2026-06-15"), 3);
	const late = { ...thrice, activeSince: "2026-06-11" };
	const [item] = dueToday(
		[late],
		sessionFacts([
			row("j2", local(2026, 6, 11)),
			row("j2", local(2026, 6, 12, 9)),
		]),
		local(2026, 6, 12, 20),
	);
	assert.equal(item.targetWeek, 2);
	assert.equal(item.status, "week_done");
	// Not listed before it becomes active
	assert.deepEqual(dueToday([late], [], local(2026, 6, 10)), []);
});

test("a 48 h delay across midnight is counted in real hours", () => {
	const gap = { ...thrice, minGapHours: 48 };
	const sessions = sessionFacts([
		row("j2", local(2026, 6, 8, 21), { endedAt: local(2026, 6, 8, 22) }),
	]);
	const [wednesday] = dueToday([gap], sessions, local(2026, 6, 10, 21));
	assert.equal(wednesday.status, "waiting");
	assert.equal(wednesday.availableAt, local(2026, 6, 10, 22).getTime());
	const [later] = dueToday([gap], sessions, local(2026, 6, 10, 22, 30));
	assert.equal(later.status, "due");
	assert.equal(later.availableAt, null);
});

test("a 4 h delay within the day", () => {
	const gap = { ...twice, minGapHours: 4 };
	const sessions = sessionFacts([
		row("j1", local(2026, 6, 10, 8), { endedAt: local(2026, 6, 10, 8, 30) }),
	]);
	const [item] = dueToday([gap], sessions, local(2026, 6, 10, 10));
	assert.equal(item.status, "waiting");
	assert.equal(item.availableAt, local(2026, 6, 10, 12, 30).getTime());
	assert.equal(
		dueToday([gap], sessions, local(2026, 6, 10, 13))[0].status,
		"due",
	);
	// Once the day is done, the delay no longer matters
	const done = sessionFacts([
		row("j1", local(2026, 6, 10, 8)),
		row("j1", local(2026, 6, 10, 12)),
	]);
	assert.equal(dueToday([gap], done, local(2026, 6, 10, 13))[0].status, "done");
});

test("a cadence reads in words", () => {
	assert.equal(cadenceText("free", null, null), "Libre");
	assert.equal(cadenceText("free", null, 48), "Libre, 48 h entre deux");
	assert.equal(cadenceText("per_day", 2, null), "2 fois par jour");
	assert.equal(
		cadenceText("per_week", 3, 48),
		"3 fois par semaine, 48 h entre deux",
	);
});

test("when a waiting day is available again reads in local time", () => {
	const now = local(2026, 6, 10, 10);
	assert.equal(
		availabilityText(local(2026, 6, 10, 18, 30).getTime(), now),
		"à 18 h 30",
	);
	assert.equal(
		availabilityText(local(2026, 6, 11, 9).getTime(), now),
		"demain à 9 h",
	);
	// 11 June 2026 is a Thursday
	assert.equal(
		availabilityText(local(2026, 6, 12, 9, 5).getTime(), now),
		"vendredi à 9 h 05",
	);
	assert.equal(
		availabilityText(local(2026, 6, 24, 7).getTime(), now),
		"le 24/06 à 7 h",
	);
});

test("the ring counts each session expected today and the journal", () => {
	const sessions = sessionFacts([
		row("j1", local(2026, 6, 10, 8)),
		row("j1", local(2026, 6, 10, 9)),
		row("j1", local(2026, 6, 10, 10)),
	]);
	const items = dueToday([twice, thrice], sessions, local(2026, 6, 10, 20));
	// A third session does not count twice; the weekly day stays out
	assert.deepEqual(dayRing(items, { filled: 2, total: 3 }), {
		done: 2,
		total: 3,
	});
	assert.deepEqual(dayRing(items, { filled: 3, total: 3 }), {
		done: 3,
		total: 3,
	});
	assert.deepEqual(dayRing([], { filled: 0, total: 0 }), { done: 0, total: 0 });
});

// Active days and streaks ---------------------------------------------------------------------------

const note = indicator({ id: "note" });
const weekly = indicator({ id: "weekly", cadence: "weekly" });
const archived = indicator({
	id: "old",
	archived_at: "2026-05-01T10:00:00Z",
});

test("a day is active with a done session or a daily value", () => {
	const statuses = dayStatuses(
		"2026-06-08",
		"2026-06-12",
		sessionFacts([
			row("j1", local(2026, 6, 8)),
			row("j1", local(2026, 6, 9), { done: false }),
		]),
		[note, weekly, archived],
		[
			entry("weekly", "2026-06-08"), // a weekly value: not a daily one
			entry("note", "2026-06-10"),
			entry("old", "2026-06-11"), // archived since, but the day was noted
		],
	);
	assert.deepEqual(
		statuses.map((s) => [s.day, s.active, s.sessionsDone]),
		[
			["2026-06-08", true, 1],
			["2026-06-09", false, 0],
			["2026-06-10", true, 0],
			["2026-06-11", true, 0],
			["2026-06-12", false, 0],
		],
	);
	// The weekly value counts for every day of its week; archived indicators are not expected
	assert.deepEqual(
		statuses.map((s) => s.journalFilled),
		[1, 1, 2, 1, 1],
	);
	assert.equal(statuses[0].journalTotal, 2);
});

test("a month of statuses, across a daylight saving change", () => {
	const statuses = dayStatuses("2026-03-01", "2026-03-31", [], [note], []);
	assert.equal(statuses.length, 31);
	assert.equal(statuses[0].day, "2026-03-01");
	assert.equal(statuses[30].day, "2026-03-31");
	assert.deepEqual(
		statuses.map((s) => s.day),
		dayRange("2026-03-01", "2026-03-31"),
	);
	const april = dayStatuses("2026-04-01", "2026-04-30", [], [note], []);
	assert.equal(april.length, 30);
});

const activeOn = (days: string[], from: string, to: string) =>
	dayStatuses(
		from,
		to,
		[],
		[note],
		days.map((d) => entry("note", d)),
	);

test("an empty today does not break the streak", () => {
	const statuses = activeOn(
		["2026-06-07", "2026-06-08", "2026-06-09"],
		"2026-06-01",
		"2026-06-10",
	);
	assert.deepEqual(streak(statuses, "2026-06-10"), {
		current: 3,
		includesToday: false,
		best: 3,
	});
	const withToday = activeOn(
		["2026-06-07", "2026-06-08", "2026-06-09", "2026-06-10"],
		"2026-06-01",
		"2026-06-10",
	);
	assert.deepEqual(streak(withToday, "2026-06-10"), {
		current: 4,
		includesToday: true,
		best: 4,
	});
});

test("a missed day ends the streak, the best one stays", () => {
	const statuses = activeOn(
		[
			"2026-06-01",
			"2026-06-02",
			"2026-06-03",
			"2026-06-04",
			// 5 June missed
			"2026-06-06",
			"2026-06-07",
		],
		"2026-06-01",
		"2026-06-08",
	);
	assert.deepEqual(streak(statuses, "2026-06-08"), {
		current: 2,
		includesToday: false,
		best: 4,
	});
	// Two days missed: no current streak, nothing to lose
	assert.equal(streak(statuses, "2026-06-09").current, 0);
	assert.equal(streak([], "2026-06-09").best, 0);
});

test("active days over 30 days, and per week", () => {
	const days = dayRange("2026-05-01", "2026-06-10").filter(
		(_, index) => index % 2 === 0,
	);
	const statuses = activeOn(days, "2026-05-01", "2026-06-10");
	// Every other day from 1 May: 13 to 31 May (10 days) and 2 to 10 June (5 days)
	assert.equal(activeDayCount(statuses, "2026-06-10", 30), 15);
	assert.equal(activeDayCount(statuses, "2026-06-10", 1), 1);
	const weeks = weeklyActiveDays(statuses, "2026-06-10", 2);
	// Week of 1 June (Monday): 2, 4, 6 June; week of 8 June so far: 8 and 10 June, 3 days elapsed
	assert.deepEqual(weeks, [
		{ week: "2026-06-01", active: 3, days: 7 },
		{ week: "2026-06-08", active: 2, days: 3 },
	]);
});

// Adherence -----------------------------------------------------------------------------------------

const facts = (dayId: string, dates: Date[]): SessionFact[] =>
	sessionFacts(dates.map((date) => row(dayId, date)));

test("adherence caps each day at its target", () => {
	const sessions = facts("j1", [
		local(2026, 6, 8, 8),
		local(2026, 6, 8, 12),
		local(2026, 6, 8, 18), // a third one does not make up for 9 June
		local(2026, 6, 10, 8),
	]);
	assert.deepEqual(adherence(twice, sessions, "2026-06-08", "2026-06-10"), {
		done: 3,
		expected: 6,
		rate: 0.5,
	});
});

test("adherence over a partial week expects its share", () => {
	const sessions = facts("j2", [
		local(2026, 6, 8),
		local(2026, 6, 9),
		local(2026, 6, 10),
		local(2026, 6, 11),
		local(2026, 6, 12),
	]);
	// A full week: 3 expected, 5 done, capped at 3
	assert.deepEqual(adherence(thrice, sessions, "2026-06-08", "2026-06-14"), {
		done: 3,
		expected: 3,
		rate: 1,
	});
	// Wednesday to Sunday: 5 days of 7, 3 × 5 / 7 rounded up is 3; then Monday alone, 1
	assert.deepEqual(adherence(thrice, sessions, "2026-06-10", "2026-06-15"), {
		done: 3,
		expected: 4,
		rate: 0.75,
	});
});

test("adherence with nothing expected has no rate", () => {
	assert.deepEqual(
		adherence(day({ id: "free" }), [], "2026-06-08", "2026-06-14"),
		{ done: 0, expected: 0, rate: null },
	);
	// Not active yet over the range
	assert.deepEqual(
		adherence(
			{ ...twice, activeSince: "2026-06-20" },
			[],
			"2026-06-08",
			"2026-06-14",
		),
		{ done: 0, expected: 0, rate: null },
	);
});
