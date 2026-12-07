import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays, dayRange } from "../journal/dates.ts";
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
	evaluateCriterion,
	evaluateStage,
	windowStart,
	type EvalContext,
} from "./criteria.ts";
import {
	cleanCriterion,
	criterionProblem,
	documentOf,
	newCriterion,
	stageProblem,
} from "./document.ts";
import {
	adherenceText,
	aggregateText,
	groupText,
	insufficientText,
	matchingText,
	minDaysText,
	plural,
	ruleText,
	sessionsText,
	shortDay,
	stageSummaryText,
	thresholdText,
} from "./explain.ts";
import {
	activeDays,
	criteriaDays,
	sessionFacts,
	type ActiveDay,
	type Criterion,
	type CriterionGroup,
	type SessionFact,
	type SessionRow,
	type Stage,
	type Transition,
} from "./model.ts";
import {
	pathwayState,
	timeline,
	transitionKind,
	type PathwayState,
} from "./position.ts";
import { overviewOf, pathwayFigures, stageLinks } from "./overview.ts";
import { proposeTransition } from "./proposal.ts";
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

// Pathways ------------------------------------------------------------------------------------------

const stages: Stage[] = [
	{ id: "e1", position: 1, name: "Étape 1", expected_days: 14 },
	{ id: "e2", position: 2, name: "Étape 2", expected_days: 21 },
	{ id: "e3", position: 3, name: "Étape 3", expected_days: null },
];

let transitionId = 0;
function move(
	kind: Transition["kind"],
	to: string | null,
	on: string,
	createdAt = `${on}T12:00:00Z`,
): Transition {
	transitionId += 1;
	return {
		id: `t${transitionId}`,
		from_stage_id: null,
		to_stage_id: to,
		to_stage_name: stages.find((stage) => stage.id === to)?.name ?? null,
		kind,
		effective_on: on,
		created_at: createdAt,
	};
}

test("a pathway not started, active, then finished", () => {
	assert.equal(
		pathwayState("p", stages, [], "2026-06-10").status,
		"not_started",
	);

	const started = [move("start", "e1", "2026-06-01")];
	const active = pathwayState("p", stages, started, "2026-06-10");
	assert.equal(active.status, "active");
	assert.equal(active.stageId, "e1");
	assert.equal(active.enteredOn, "2026-06-01");
	assert.equal(active.daysInStage, 10);
	assert.equal(active.startedOn, "2026-06-01");
	// The day of entry is day 1
	assert.equal(pathwayState("p", stages, started, "2026-06-01").daysInStage, 1);

	const finished = pathwayState(
		"p",
		stages,
		[...started, move("finish", null, "2026-06-20")],
		"2026-06-25",
	);
	assert.equal(finished.status, "finished");
	assert.equal(finished.stageId, null);
	assert.equal(finished.finishedOn, "2026-06-20");
});

test("two transitions on one day follow the order they were written in", () => {
	const later = move("advance", "e2", "2026-06-05", "2026-06-05T18:00:00Z");
	const earlier = move("start", "e1", "2026-06-05", "2026-06-05T08:00:00Z");
	const state = pathwayState("p", stages, [later, earlier], "2026-06-06");
	assert.equal(state.stageId, "e2");
	assert.equal(state.daysInStage, 2);
});

test("a transition written later but dated earlier takes its place in time", () => {
	const state = pathwayState(
		"p",
		stages,
		[
			move("advance", "e2", "2026-06-10", "2026-06-10T08:00:00Z"),
			// Back-dated: written on the 12th for the 3rd
			move("start", "e1", "2026-06-03", "2026-06-12T08:00:00Z"),
		],
		"2026-06-12",
	);
	assert.equal(state.stageId, "e2");
	assert.equal(state.enteredOn, "2026-06-10");
	assert.equal(state.startedOn, "2026-06-03");
});

test("a deleted current stage keeps its name", () => {
	const gone: Transition = {
		...move("advance", "e2", "2026-06-05"),
		to_stage_id: null,
		to_stage_name: "Étape supprimée",
	};
	const state = pathwayState(
		"p",
		stages,
		[move("start", "e1", "2026-06-01"), gone],
		"2026-06-06",
	);
	assert.equal(state.status, "active");
	assert.equal(state.stageId, null);
	assert.equal(state.stageName, "Étape supprimée");
});

test("the timeline: real days, a second visit, upcoming and skipped stages", () => {
	const segments = timeline(
		stages,
		[
			move("start", "e1", "2026-06-01"),
			move("advance", "e2", "2026-06-15"),
			move("retreat", "e1", "2026-06-20"),
			move("advance", "e2", "2026-06-25"),
		],
		"2026-06-30",
	);
	assert.deepEqual(
		segments.map((segment) => [
			segment.name,
			segment.state,
			segment.days,
			segment.visits,
		]),
		[
			// 14 days, then 5 more after stepping back
			["Étape 1", "past", 19, 2],
			// 5 days, then 6 since the 25th, today included
			["Étape 2", "current", 11, 2],
			["Étape 3", "upcoming", null, 0],
		],
	);
	assert.equal(segments[0].from, "2026-06-01");
	assert.equal(segments[0].to, "2026-06-25");
	assert.deepEqual(segments[0].periods[1], {
		from: "2026-06-20",
		to: "2026-06-25",
		days: 5,
	});
	assert.equal(segments[1].to, null);
	assert.equal(segments[2].expectedDays, null);

	const jumped = timeline(
		stages,
		[move("start", "e1", "2026-06-01"), move("jump", "e3", "2026-06-10")],
		"2026-06-12",
	);
	assert.deepEqual(
		jumped.map((segment) => segment.state),
		["past", "skipped", "current"],
	);
});

test("what a change of stage is", () => {
	assert.equal(transitionKind(stages, null, "e1"), "start");
	assert.equal(transitionKind(stages, "e1", "e2"), "advance");
	assert.equal(transitionKind(stages, "e2", "e1"), "retreat");
	assert.equal(transitionKind(stages, "e1", "e3"), "jump");
	assert.equal(transitionKind(stages, "e3", null), "finish");
});

test("a program day linked to stages is only expected during them", () => {
	const programs = [
		{
			id: "p",
			name: "Programme A",
			program_days: [
				{
					id: "always",
					name: "Jour 1",
					position: 1,
					cadence: "per_day" as const,
					cadence_count: 1,
					min_gap_hours: null,
				},
				{
					id: "stage1",
					name: "Jour 2",
					position: 2,
					cadence: "per_day" as const,
					cadence_count: 2,
					min_gap_hours: null,
				},
				{
					id: "stage2",
					name: "Jour 3",
					position: 3,
					cadence: "per_week" as const,
					cadence_count: 3,
					min_gap_hours: null,
				},
			],
		},
	];
	const links = [
		{ stage_id: "e1", program_day_id: "stage1" },
		{ stage_id: "e2", program_day_id: "stage2" },
	];
	const states: Pick<PathwayState, "status" | "stageId" | "enteredOn">[] = [
		{ status: "active", stageId: "e2", enteredOn: "2026-06-11" },
	];
	const days = activeDays(programs, links, states);
	assert.deepEqual(
		days.map((item) => [item.id, item.activeSince]),
		[
			["always", null],
			["stage2", "2026-06-11"],
		],
	);
	// Without pathways, every day is expected
	assert.equal(activeDays(programs).length, 3);
});

// Archived programs

const archivePrograms = [
	{
		id: "pa",
		name: "Programme A",
		archived_at: null,
		program_days: [
			{
				id: "a1",
				name: "Jour 1",
				position: 1,
				cadence: "per_day" as const,
				cadence_count: 1,
				min_gap_hours: null,
			},
		],
	},
	{
		id: "pb",
		name: "Programme B",
		archived_at: "2026-06-20T10:00:00.000Z",
		program_days: [
			{
				id: "b1",
				name: "Jour 1",
				position: 1,
				cadence: "per_day" as const,
				cadence_count: 2,
				min_gap_hours: 24,
			},
		],
	},
];

test("the days of an archived program are never expected, even linked to a current stage", () => {
	const links = [{ stage_id: "e1", program_day_id: "b1" }];
	const states: Pick<PathwayState, "status" | "stageId" | "enteredOn">[] = [
		{ status: "active", stageId: "e1", enteredOn: "2026-06-01" },
	];
	assert.deepEqual(
		activeDays(archivePrograms, links, states).map((item) => item.id),
		["a1"],
	);
	assert.deepEqual(
		activeDays(archivePrograms).map((item) => item.id),
		["a1"],
	);
	// A list kept on the device by an earlier build has no archived_at: its programs are current
	const [, archived] = archivePrograms;
	const { archived_at: _, ...withoutColumn } = archived;
	assert.equal(activeDays([withoutColumn]).length, 1);
	// Nothing is due today from it
	const now = local(2026, 6, 30, 9);
	assert.deepEqual(
		dueToday(activeDays(archivePrograms), [], now).map((item) => item.dayId),
		["a1"],
	);
});

test("criteria still name the day of an archived program and count its sessions, adherence expects nothing", () => {
	const days = criteriaDays(archivePrograms);
	assert.deepEqual(
		days.map((item) => [item.id, item.cadence, item.programName]),
		[
			["a1", "per_day", "Programme A"],
			["b1", "free", "Programme B"],
		],
	);
	const sessions = sessionFacts([
		row("b1", local(2026, 6, 10, 8)),
		row("b1", local(2026, 6, 12, 23, 30)),
		row("b1", local(2026, 6, 15, 0, 30)),
	]);
	const ctx = context({ enteredOn: "2026-06-01", sessions, days });
	const count = evaluateCriterion(
		criterion({
			id: "s",
			kind: "sessions",
			session_measure: "sessions",
			count_min: 3,
			program_day_id: "b1",
		}),
		ctx,
	);
	assert.equal(count.value, 3);
	assert.equal(count.status, "met");
	assert.match(count.rule, /« Jour 1 »/);
	const rate = evaluateCriterion(
		criterion({
			id: "s",
			kind: "sessions",
			session_measure: "adherence",
			threshold: 80,
			program_day_id: "b1",
		}),
		ctx,
	);
	assert.equal(rate.status, "insufficient_data");
	assert.equal(rate.possible, 0);
});

// Criteria

function criterion(
	overrides: Partial<Criterion> & Pick<Criterion, "id" | "kind">,
): Criterion {
	return {
		stage_id: "e1",
		group_id: null,
		role: "advance",
		position: 0,
		label: null,
		indicator_id: null,
		aggregate: null,
		comparator: null,
		threshold: null,
		reference: "value",
		window_days: null,
		count_min: null,
		count_max: null,
		min_entries: null,
		program_day_id: null,
		session_measure: null,
		watch_action: null,
		confirmed_on: null,
		...overrides,
	};
}

const indicatorA = indicator({ id: "a", name: "Indicateur A" });
const weeklyB = indicator({ id: "b", name: "Indicateur B", cadence: "weekly" });
const hoursC = indicator({
	id: "c",
	name: "Indicateur C",
	kind: "number",
	min_value: null,
	max_value: null,
	unit: "h",
});

const valued = (id: string, date: string, value: number): Entry => ({
	indicator_id: id,
	entry_date: date,
	value_number: value,
	value_text: null,
});

/** Values of an indicator on consecutive days, the last one on `to` */
function series(id: string, to: string, values: number[]): Entry[] {
	return values.map((value, index) =>
		valued(id, addDays(to, index - values.length + 1), value),
	);
}

function context(overrides: Partial<EvalContext> = {}): EvalContext {
	return {
		today: "2026-06-30",
		enteredOn: "2026-06-01",
		indicators: [indicatorA, weeklyB, hoursC],
		entries: [],
		sessions: [],
		days: [twice, thrice],
		stageDayIds: [],
		baseline: null,
		...overrides,
	};
}

const onIndicator = (overrides: Partial<Criterion>) =>
	criterion({
		id: "c1",
		kind: "indicator",
		indicator_id: "a",
		comparator: "lte",
		threshold: 3,
		window_days: 14,
		min_entries: 10,
		aggregate: "average",
		...overrides,
	});

test("an indicator criterion by aggregate", () => {
	// 14 days: ten 2s and four 5s
	const entries = series(
		"a",
		"2026-06-30",
		[2, 2, 2, 2, 2, 5, 2, 2, 2, 5, 2, 5, 2, 5],
	);
	const ctx = context({ entries });
	const average = evaluateCriterion(onIndicator({}), ctx);
	assert.equal(average.status, "met");
	assert.equal(Math.round((average.value as number) * 100) / 100, 2.86);
	assert.equal(average.text, "Moyenne : 2,9 (3 ou moins requis)");

	const sum = evaluateCriterion(
		onIndicator({ aggregate: "sum", comparator: "gte", threshold: 40 }),
		ctx,
	);
	assert.equal(sum.value, 40);
	assert.equal(sum.status, "met");

	const min = evaluateCriterion(
		onIndicator({ aggregate: "min", comparator: "gte", threshold: 3 }),
		ctx,
	);
	assert.equal(min.value, 2);
	assert.equal(min.status, "not_met");
	assert.equal(min.progress, 2 / 3);

	const max = evaluateCriterion(onIndicator({ aggregate: "max" }), ctx);
	assert.equal(max.value, 5);
	assert.equal(max.status, "not_met");

	const atLeast = evaluateCriterion(
		onIndicator({ aggregate: "matching_days", count_min: 10 }),
		ctx,
	);
	assert.equal(atLeast.status, "met");
	assert.equal(atLeast.text, "10 jours sur 14 à 3 ou moins");
	const notEnough = evaluateCriterion(
		onIndicator({ aggregate: "matching_days", count_min: 12 }),
		ctx,
	);
	assert.equal(notEnough.status, "not_met");
	assert.equal(notEnough.progress, 10 / 12);

	// At most 3 days at 5 or more: there are 4
	const atMost = evaluateCriterion(
		onIndicator({
			aggregate: "matching_days",
			comparator: "gte",
			threshold: 5,
			count_max: 3,
		}),
		ctx,
	);
	assert.equal(atMost.value, 4);
	assert.equal(atMost.status, "not_met");
	assert.equal(
		evaluateCriterion(
			onIndicator({
				aggregate: "matching_days",
				comparator: "gte",
				threshold: 5,
				count_max: 4,
			}),
			ctx,
		).status,
		"met",
	);
});

test("days without a value are not zeros: too few values is insufficient data", () => {
	const ctx = context({
		entries: series("a", "2026-06-30", [1, 1, 1, 1, 1, 1]),
	});
	const result = evaluateCriterion(onIndicator({}), ctx);
	assert.equal(result.status, "insufficient_data");
	assert.equal(result.text, "6 valeurs sur 10 nécessaires");
	assert.equal(result.progress, 0.6);

	// "At most 0 days at 7 or more" over an empty journal is not met: nothing was noted
	const empty = evaluateCriterion(
		onIndicator({
			aggregate: "matching_days",
			comparator: "gte",
			threshold: 7,
			count_max: 0,
		}),
		context(),
	);
	assert.equal(empty.status, "insufficient_data");
});

test("the window is cut at the day the stage was entered", () => {
	assert.equal(
		windowStart(14, { today: "2026-06-30", enteredOn: "2026-06-25" }),
		"2026-06-25",
	);
	assert.equal(
		windowStart(null, { today: "2026-06-30", enteredOn: "2026-06-25" }),
		"2026-06-25",
	);
	const ctx = context({
		enteredOn: "2026-06-29",
		// The day before entering is ignored
		entries: [valued("a", "2026-06-28", 9), valued("a", "2026-06-29", 1)],
	});
	const result = evaluateCriterion(
		onIndicator({ aggregate: "max", min_entries: 1 }),
		ctx,
	);
	assert.equal(result.value, 1);
	assert.equal(result.counted, 1);
	assert.equal(result.possible, 2);
});

test("a weekly indicator over 28 days: four values on Mondays", () => {
	// Mondays of June 2026: 1, 8, 15, 22, 29
	const entries = ["2026-06-08", "2026-06-15", "2026-06-22", "2026-06-29"].map(
		(date) => valued("b", date, 2),
	);
	const result = evaluateCriterion(
		onIndicator({
			indicator_id: "b",
			aggregate: "matching_days",
			window_days: 28,
			min_entries: 4,
			count_min: 4,
		}),
		context({ entries }),
	);
	assert.equal(result.status, "met");
	assert.equal(result.possible, 4);
	assert.equal(result.text, "4 valeurs sur 4 à 3 ou moins");
});

test("compared to the baseline: met, not met, empty baseline", () => {
	const baselineEntries = series("a", "2026-05-14", [6, 6, 6, 6, 6, 6, 6]);
	const recent = series("a", "2026-06-30", [4, 4, 4, 4, 4, 4, 4]);
	const rule = onIndicator({
		reference: "baseline",
		comparator: "lte",
		threshold: -1,
		window_days: 7,
		min_entries: 5,
	});
	const ctx = context({
		entries: [...baselineEntries, ...recent],
		baseline: { from: "2026-05-08", to: "2026-05-14" },
	});
	const met = evaluateCriterion(rule, ctx);
	assert.equal(met.value, -2);
	assert.equal(met.status, "met");
	assert.equal(met.text, "Écart avec la référence : -2 (-1 ou moins requis)");
	assert.equal(
		evaluateCriterion({ ...rule, threshold: -3 }, ctx).status,
		"not_met",
	);
	assert.equal(
		evaluateCriterion(rule, {
			...ctx,
			baseline: { from: "2026-04-01", to: "2026-04-07" },
		}).status,
		"insufficient_data",
	);
});

test("sessions: count, active days, adherence; one day or the stage's days", () => {
	const sessions = sessionFacts([
		row("j1", local(2026, 6, 28, 8)),
		row("j1", local(2026, 6, 28, 18)),
		row("j1", local(2026, 6, 29, 8)),
		row("j2", local(2026, 6, 29, 10)),
		// Started, not finished: never counted
		row("j1", local(2026, 6, 30, 8), { done: false }),
	]);
	const ctx = context({
		enteredOn: "2026-06-28",
		sessions,
		stageDayIds: ["j1", "j2"],
	});
	const count = evaluateCriterion(
		criterion({
			id: "s",
			kind: "sessions",
			session_measure: "sessions",
			count_min: 5,
		}),
		ctx,
	);
	assert.equal(count.value, 4);
	assert.equal(count.status, "not_met");
	assert.equal(count.text, "4 séances (5 requises)");

	const ofOneDay = evaluateCriterion(
		criterion({
			id: "s",
			kind: "sessions",
			session_measure: "sessions",
			count_min: 3,
			program_day_id: "j1",
		}),
		ctx,
	);
	assert.equal(ofOneDay.value, 3);
	assert.equal(ofOneDay.status, "met");

	const activeDaysResult = evaluateCriterion(
		criterion({
			id: "s",
			kind: "sessions",
			session_measure: "active_days",
			count_min: 2,
		}),
		ctx,
	);
	assert.equal(activeDaysResult.value, 2);
	assert.equal(activeDaysResult.status, "met");

	// j1 twice a day over 3 days: 6 expected, 3 done (capped per day); j2 three times a week: 3 × 3/7
	// rounded up for the Sunday 28th, 1, then 3 × 2/7 rounded up for Monday and Tuesday, 1: 2 expected
	const rate = evaluateCriterion(
		criterion({
			id: "s",
			kind: "sessions",
			session_measure: "adherence",
			threshold: 50,
			window_days: 14,
		}),
		ctx,
	);
	assert.equal(rate.counted, 4);
	assert.equal(rate.possible, 8);
	assert.equal(rate.status, "met");
	assert.equal(rate.text, "4 sur 8 prévues · 50 % (50 % requis)");
});

test("a minimum length counts the day of entry as day 1", () => {
	const rule = criterion({ id: "m", kind: "min_days", count_min: 14 });
	const first = evaluateCriterion(
		rule,
		context({ enteredOn: "2026-06-30", today: "2026-06-30" }),
	);
	assert.equal(first.value, 1);
	assert.equal(first.text, "Jour 1 sur 14");
	assert.equal(
		evaluateCriterion(rule, context({ enteredOn: "2026-06-17" })).status,
		"met",
	);
	assert.equal(
		evaluateCriterion(rule, context({ enteredOn: "2026-06-18" })).status,
		"not_met",
	);
});

test("a manual criterion is only confirmed by the user, once per visit", () => {
	const rule = criterion({ id: "x", kind: "manual", label: "Point A vérifié" });
	assert.equal(evaluateCriterion(rule, context()).status, "to_confirm");
	const confirmed = evaluateCriterion(
		{ ...rule, confirmed_on: "2026-06-12" },
		context(),
	);
	assert.equal(confirmed.status, "confirmed");
	assert.equal(confirmed.text, "Confirmé le 12 juin");
	// Confirmed during an earlier visit of the stage: asked again
	assert.equal(
		evaluateCriterion(
			{ ...rule, confirmed_on: "2026-05-20" },
			context({ enteredOn: "2026-06-01" }),
		).status,
		"to_confirm",
	);
	assert.equal(
		evaluateCriterion(
			{ ...rule, role: "watch", watch_action: "alert", stage_id: null },
			context(),
		).status,
		"note",
	);
});

test("a group of k criteria among n", () => {
	const group: CriterionGroup = {
		id: "g",
		stage_id: "e1",
		position: 0,
		label: "Au moins 2 sur 3",
		min_met: 2,
	};
	const entries = series("a", "2026-06-30", Array(14).fill(2));
	const inGroup = [
		onIndicator({ id: "g1", group_id: "g", position: 1 }),
		onIndicator({ id: "g2", group_id: "g", position: 2, aggregate: "max" }),
		onIndicator({ id: "g3", group_id: "g", position: 3, indicator_id: "c" }),
	];
	const ctx = context({ entries });
	const evaluation = evaluateStage("e1", inGroup, [group], ctx);
	assert.equal(evaluation.advance.length, 0);
	assert.equal(evaluation.groups[0].met, 2);
	assert.equal(evaluation.groups[0].text, "2 sur 3 remplis, 2 requis");
	assert.equal(evaluation.groups[0].status, "met");
	assert.equal(evaluation.passable, true);
	assert.deepEqual([evaluation.met, evaluation.total], [1, 1]);

	const harder = evaluateStage("e1", inGroup, [{ ...group, min_met: 3 }], ctx);
	assert.equal(harder.passable, false);
	assert.equal(harder.groups[0].text, "2 sur 3 remplis, 3 requis");
});

// Proposals

const stateOn = (stageId: string): PathwayState => ({
	pathwayId: "p",
	status: "active",
	stageId,
	stageName: null,
	enteredOn: "2026-06-01",
	daysInStage: 30,
	startedOn: "2026-06-01",
	finishedOn: null,
	lastTransition: null,
});

test("proposals: move on, confirm, step back first, alert, nothing", () => {
	const entries = series("a", "2026-06-30", Array(14).fill(2));
	const ctx = context({ entries, stageDayIds: [] });
	const met = onIndicator({ id: "ok", label: null });
	const manual = criterion({
		id: "man",
		kind: "manual",
		label: "Point A vérifié",
	});
	const watchHigh = (action: "alert" | "retreat") =>
		onIndicator({
			id: `w-${action}`,
			role: "watch",
			watch_action: action,
			stage_id: null,
			label: `Message ${action}`,
			aggregate: "matching_days",
			comparator: "lte",
			threshold: 2,
			window_days: 3,
			min_entries: 2,
			count_min: 2,
		});
	const propose = (
		stageId: string,
		criteria: Criterion[],
		snoozed: string | null = null,
	) =>
		proposeTransition(
			stages,
			stateOn(stageId),
			evaluateStage(
				stageId,
				criteria.map((c) => ({
					...c,
					stage_id: c.role === "watch" ? null : stageId,
				})),
				[],
				ctx,
			),
			snoozed,
			"2026-06-30",
		);

	assert.deepEqual(propose("e1", [met]), {
		kind: "advance",
		toStageId: "e2",
		reasons: [
			"Moyenne de « Indicateur A » sur 14 jours : 3 ou moins : Moyenne : 2 (3 ou moins requis)",
		],
	});
	// The last stage moves on to the end of the pathway
	assert.equal(propose("e3", [met])?.kind, "advance");
	assert.equal(
		(propose("e3", [met]) as { toStageId: string | null }).toStageId,
		null,
	);

	assert.deepEqual(propose("e1", [met, manual]), {
		kind: "confirm_needed",
		pending: ["Point A vérifié"],
	});
	// Something measurable is not met: nothing to confirm yet
	assert.equal(
		propose("e1", [onIndicator({ id: "no", threshold: 1 }), manual]),
		null,
	);

	assert.deepEqual(
		propose("e2", [met, watchHigh("alert"), watchHigh("retreat")]),
		{
			kind: "retreat",
			toStageId: "e1",
			reasons: ["Message retreat"],
		},
	);
	// From the first stage, stepping back is an alert
	assert.deepEqual(propose("e1", [met, watchHigh("retreat")]), {
		kind: "alert",
		reasons: ["Message retreat"],
	});
	assert.deepEqual(propose("e2", [met, watchHigh("alert")]), {
		kind: "alert",
		reasons: ["Message alert"],
	});
	// Snoozed: no alert, and still no moving on while the rule holds
	assert.equal(propose("e2", [met, watchHigh("alert")], "2026-07-07"), null);
	assert.equal(
		propose("e2", [met, watchHigh("alert")], "2026-06-30")?.kind,
		"alert",
	);

	// A stage without advance criteria is passed by hand
	assert.equal(propose("e1", []), null);
	assert.equal(
		proposeTransition(
			stages,
			{ ...stateOn("e1"), status: "finished", stageId: null },
			evaluateStage("e1", [met], [], ctx),
			null,
			"2026-06-30",
		),
		null,
	);
});

// Sentences

test("every sentence, singular and plural, decimal commas", () => {
	assert.equal(plural(0, "jour"), "0 jour");
	assert.equal(plural(1, "jour"), "1 jour");
	assert.equal(plural(2, "jour"), "2 jours");
	assert.equal(shortDay("2026-11-03"), "3 nov.");
	assert.equal(shortDay("2026-03-01"), "1er mars");
	assert.equal(thresholdText("lte", 3, indicatorA), "3 ou moins");
	assert.equal(thresholdText("gte", 7.5, hoursC), "7,5 h ou plus");
	assert.equal(
		thresholdText("gte", 1, indicator({ id: "y", kind: "yes_no" })),
		"oui",
	);
	assert.equal(
		thresholdText("lte", 0, indicator({ id: "y", kind: "yes_no" })),
		"non",
	);
	// A yes / no threshold is quoted: "non requis" alone would read as "not required"
	assert.equal(
		aggregateText(
			0.5,
			onIndicator({ comparator: "lte", threshold: 0 }),
			indicator({ id: "y", kind: "yes_no" }),
		),
		"Moyenne : 0,5 (« non » requis)",
	);
	assert.equal(
		aggregateText(
			3.24,
			onIndicator({ comparator: "lte", threshold: 3 }),
			indicatorA,
		),
		"Moyenne : 3,2 (3 ou moins requis)",
	);
	// Rounded to one decimal, 0,487 would read "0,5" next to "0,5 ou plus requis" and not met
	assert.equal(
		aggregateText(
			0.487,
			onIndicator({ comparator: "gte", threshold: 0.5, reference: "baseline" }),
			indicatorA,
		),
		"Écart avec la référence : +0,49 (0,5 ou plus requis)",
	);
	assert.equal(
		aggregateText(
			4.04,
			onIndicator({ comparator: "lte", threshold: 4 }),
			indicatorA,
		),
		"Moyenne : 4,04 (4 ou moins requis)",
	);
	assert.equal(
		aggregateText(
			4,
			onIndicator({ comparator: "lte", threshold: 4 }),
			indicatorA,
		),
		"Moyenne : 4 (4 ou moins requis)",
	);
	// Three decimals still round onto the threshold: the value is cut on its own side
	assert.equal(
		aggregateText(
			0.4996,
			onIndicator({ comparator: "gte", threshold: 0.5 }),
			indicatorA,
		),
		"Moyenne : 0,499 (0,5 ou plus requis)",
	);
	assert.equal(
		aggregateText(
			0.5004,
			onIndicator({ comparator: "lte", threshold: 0.5 }),
			indicatorA,
		),
		"Moyenne : 0,501 (0,5 ou moins requis)",
	);
	// The sign is the shown number's: a tiny gap reads "0", never "+0"
	assert.equal(
		aggregateText(
			0.00001,
			onIndicator({ comparator: "gte", threshold: 1, reference: "baseline" }),
			indicatorA,
		),
		"Écart avec la référence : 0 (1 ou plus requis)",
	);
	assert.equal(insufficientText(1, 1), "1 valeur sur 1 nécessaire");
	assert.equal(insufficientText(0, 10), "0 valeur sur 10 nécessaires");
	assert.equal(
		matchingText(1, 14, onIndicator({}), indicatorA),
		"1 jour sur 14 à 3 ou moins",
	);
	assert.equal(sessionsText(1, 3, "sessions"), "1 séance (3 requises)");
	assert.equal(
		sessionsText(2, 3, "active_days"),
		"2 jours avec séance (3 requis)",
	);
	assert.equal(adherenceText(1, 1, 80), "1 sur 1 prévue · 100 % (80 % requis)");
	assert.equal(
		adherenceText(12, 14, 80.5),
		"12 sur 14 prévues · 86 % (80,5 % requis)",
	);
	assert.equal(minDaysText(9, 14), "Jour 9 sur 14");
	assert.equal(groupText(1, 2, 1), "1 sur 2 rempli, 1 requis");
	assert.equal(groupText(3, 6, 3), "3 sur 6 remplis, 3 requis");
	assert.equal(stageSummaryText(1, 1), "1 critère sur 1 rempli");
	assert.equal(stageSummaryText(3, 5), "3 critères sur 5 remplis");

	const names = { indicator: indicatorA, dayName: null };
	assert.equal(
		ruleText(onIndicator({ aggregate: "matching_days", count_min: 12 }), names),
		"« Indicateur A » à 3 ou moins au moins 12 jours sur 14",
	);
	assert.equal(
		ruleText(
			onIndicator({ aggregate: "matching_days", count_min: 10, count_max: 12 }),
			names,
		),
		"« Indicateur A » à 3 ou moins entre 10 et 12 jours sur 14",
	);
	assert.equal(
		ruleText(
			onIndicator({
				indicator_id: "b",
				aggregate: "matching_days",
				count_max: 1,
				window_days: 28,
			}),
			{ indicator: weeklyB, dayName: null },
		),
		"« Indicateur B » à 3 ou moins au plus 1 fois sur 28",
	);
	assert.equal(
		ruleText(onIndicator({}), names),
		"Moyenne de « Indicateur A » sur 14 jours : 3 ou moins",
	);
	assert.equal(
		ruleText(onIndicator({ reference: "baseline", threshold: -1.5 }), names),
		"Moyenne de « Indicateur A » sur 14 jours : écart avec la référence de -1,5 ou moins",
	);
	assert.equal(
		ruleText(
			onIndicator({
				aggregate: "sum",
				comparator: "gte",
				threshold: 10,
				window_days: 7,
				indicator_id: "c",
			}),
			{ indicator: hoursC, dayName: null },
		),
		"Total de « Indicateur C » sur 7 jours : 10 h ou plus",
	);
	assert.equal(
		ruleText(
			criterion({
				id: "s",
				kind: "sessions",
				session_measure: "sessions",
				count_min: 1,
			}),
			{
				indicator: null,
				dayName: null,
			},
		),
		"Au moins 1 séance depuis le début de l’étape",
	);
	assert.equal(
		ruleText(
			criterion({
				id: "s",
				kind: "sessions",
				session_measure: "active_days",
				count_min: 10,
				window_days: 14,
			}),
			{ indicator: null, dayName: "Jour 1" },
		),
		"Au moins 10 jours avec une séance de « Jour 1 » sur 14 jours",
	);
	assert.equal(
		ruleText(
			criterion({
				id: "s",
				kind: "sessions",
				session_measure: "adherence",
				threshold: 80,
				window_days: 1,
			}),
			{ indicator: null, dayName: null },
		),
		"Assiduité de 80 % ou plus sur 1 jour",
	);
	assert.equal(
		ruleText(criterion({ id: "m", kind: "min_days", count_min: 1 }), names),
		"Au moins 1 jour dans l’étape",
	);
	assert.equal(
		ruleText(
			criterion({ id: "x", kind: "manual", label: "Point A vérifié" }),
			names,
		),
		"Point A vérifié",
	);
});

// Editor document and overview

test("the editor's document: order, watch rules apart, coherent columns", () => {
	const doc = documentOf({
		name: "Parcours A",
		note: null,
		baseline_from: null,
		baseline_to: null,
		stages: [
			{ ...stages[1], note: null, day_ids: [] },
			{ ...stages[0], note: null, day_ids: ["j1"] },
		],
		groups: [{ id: "g", stage_id: "e1", position: 0, label: null, min_met: 1 }],
		criteria: [
			criterion({ id: "b", kind: "min_days", count_min: 3, position: 2 }),
			criterion({
				id: "a",
				kind: "manual",
				label: "Point A",
				position: 1,
				group_id: "g",
			}),
			criterion({
				id: "w",
				kind: "manual",
				label: "Repère",
				role: "watch",
				watch_action: "alert",
				stage_id: null,
			}),
		],
	});
	assert.deepEqual(
		doc.stages.map((stage) => stage.id),
		["e1", "e2"],
	);
	assert.deepEqual(
		doc.stages[0].criteria.map((c) => c.id),
		["a", "b"],
	);
	assert.deepEqual(doc.stages[0].groups, [
		{ id: "g", label: null, min_met: 1 },
	]);
	assert.deepEqual(
		doc.watch.map((c) => c.id),
		["w"],
	);

	// Switching an indicator rule to a manual one keeps nothing of the indicator
	const switched = cleanCriterion({
		...newCriterion("x", "indicator", "advance"),
		kind: "manual",
		label: "  Point B  ",
		indicator_id: "a",
		threshold: 3,
	});
	assert.equal(switched.label, "Point B");
	assert.equal(switched.indicator_id, null);
	assert.equal(switched.window_days, null);
	assert.equal(switched.threshold, null);
});

test("the editor refuses what the database would", () => {
	const options = { weekly: false, hasBaseline: false };
	const rule = {
		...newCriterion("x", "indicator", "advance"),
		indicator_id: "a",
		threshold: 3,
	};
	assert.equal(criterionProblem(rule, options), null);
	assert.match(
		criterionProblem(
			{ ...rule, window_days: 10 },
			{ ...options, weekly: true },
		) ?? "",
		/semaine/,
	);
	assert.match(
		criterionProblem({ ...rule, aggregate: "matching_days" }, options) ?? "",
		/minimal ou maximal/,
	);
	assert.match(
		criterionProblem({ ...rule, reference: "baseline" }, options) ?? "",
		/référence/,
	);
	assert.match(
		criterionProblem(newCriterion("m", "min_days", "watch"), options) ?? "",
		/vigilance/,
	);
	assert.match(
		criterionProblem(newCriterion("m", "manual", "advance"), options) ?? "",
		/phrase/,
	);
	assert.match(
		stageProblem({
			id: "e1",
			name: "Étape 1",
			expected_days: null,
			note: null,
			program_day_ids: [],
			groups: [{ id: "g", label: "Groupe A", min_met: 2 }],
			criteria: [{ ...rule, group_id: "g" }],
		}) ?? "",
		/demande 2 critères remplis mais n’en contient que 1/,
	);
});

test("an overview: the current stage evaluated, its days linked, the figures", () => {
	const pathway = {
		id: "p",
		name: "Parcours A",
		archived_at: null,
		baseline_from: null,
		baseline_to: null,
		stages: stages.map((stage) => ({
			...stage,
			day_ids: stage.id === "e1" ? ["j1"] : stage.id === "e2" ? ["j2"] : [],
		})),
		groups: [],
		criteria: [
			criterion({ id: "m", kind: "min_days", count_min: 5, stage_id: "e2" }),
		],
		transitions: [
			move("start", "e1", "2026-06-01"),
			move("advance", "e2", "2026-06-20"),
		],
	};
	const overview = overviewOf(
		pathway,
		{
			today: "2026-06-30",
			indicators: [],
			entries: [],
			sessions: [],
			programDays: [twice, thrice],
		},
		{},
	);
	assert.equal(overview.state.stageId, "e2");
	assert.equal(overview.evaluation?.passable, true);
	assert.deepEqual(overview.proposal, {
		kind: "advance",
		toStageId: "e3",
		reasons: ["Au moins 5 jours dans l’étape : Jour 5 sur 5"],
	});
	assert.deepEqual(pathwayFigures(pathway, overview.state, "2026-06-30"), {
		day: 30,
		expectedTotal: 35,
	});
	// The day of the first stage is no longer due; the day of the current one is, since its entry
	const links = stageLinks([pathway], "2026-06-30");
	const days = activeDays(
		[
			{
				id: "prog",
				name: "Programme A",
				program_days: [
					{
						id: "j1",
						name: "Jour 1",
						position: 1,
						cadence: "per_day",
						cadence_count: 2,
						min_gap_hours: null,
					},
					{
						id: "j2",
						name: "Jour 2",
						position: 2,
						cadence: "per_week",
						cadence_count: 3,
						min_gap_hours: null,
					},
				],
			},
		],
		links.stageDays,
		links.states,
	);
	assert.deepEqual(
		days.map((item) => [item.id, item.activeSince]),
		[["j2", "2026-06-20"]],
	);
});
