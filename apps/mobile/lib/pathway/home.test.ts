import assert from "node:assert/strict";
import { test } from "node:test";

import { dueToday } from "./cadence.ts";
import {
	homeDay,
	isEmptyHome,
	journalMomentOf,
	journalText,
	nextAvailable,
	occurrenceText,
	programPosition,
	regularityText,
	sharedNames,
	shortDays,
	shownPathway,
	stageLineText,
	stageShortName,
	traceGap,
	weekDays,
	weeklyPace,
	type HomeDay,
	type HomeTask,
	type JournalProgress,
} from "./home.ts";
import { sessionFacts, type ActiveDay, type SessionRow } from "./model.ts";
import { dayStatuses } from "./streaks.ts";

// Every moment is built from local clock times: the tests mean the same thing in UTC, Paris and
// Auckland (CI runs them in the three). June has no daylight saving change in any of them.
// 8 June 2026 is a Monday.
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
	options: { done?: boolean; endedAt?: Date } = {},
): SessionRow {
	nextId += 1;
	return {
		id: `s${nextId}`,
		program_day_id: dayId,
		date_session: at.toISOString(),
		ended_at: options.endedAt ? options.endedAt.toISOString() : null,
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

const once = day({ id: "d1", name: "Routine A", cadence: "per_day", count: 1 });
const twiceDaily = day({
	id: "d2",
	name: "Routine B",
	cadence: "per_day",
	count: 2,
	minGapHours: 4,
});
const twiceWeekly = day({
	id: "w1",
	name: "Jour 2",
	cadence: "per_week",
	count: 2,
	minGapHours: 48,
});
const rotation = [
	day({ id: "r1", name: "Jour A" }),
	day({ id: "r2", name: "Jour B" }),
	day({ id: "r3", name: "Jour C" }),
];
const other = day({ id: "o1", name: "Jour 1", programId: "q" });

function plan(
	days: ActiveDay[],
	rows: SessionRow[],
	now: Date,
	options: {
		journal?: { filled: number; total: number };
		parts?: JournalProgress[];
		isNotStarted?: boolean;
	} = {},
): HomeDay {
	return homeDay({
		now,
		days,
		items: dueToday(days, sessionFacts(rows), now),
		activeProgramId: "p",
		sessions: rows.map((item) => ({ ...item, label: item.program_day_id })),
		journal: [
			...(options.journal
				? [{ moment: "day" as const, ...options.journal }]
				: []),
			...(options.parts ?? []),
		],
		isNotStarted: options.isNotStarted,
	});
}

const idOf = (task: HomeTask | null) =>
	task === null
		? null
		: task.kind === "day"
			? task.item.dayId
			: task.kind === "next"
				? task.day.id
				: task.kind;
const doneNames = (result: HomeDay) =>
	result.done.map((item) =>
		item.kind === "session" ? item.name : item.moment,
	);
const ids = (tasks: HomeTask[]) => tasks.map(idOf);

test("one thing now, in the program's order, then the rest of the day, the journal last", () => {
	const result = plan([once, twiceDaily], [], local(2026, 6, 10, 9), {
		journal: { filled: 1, total: 3 },
	});
	assert.equal(idOf(result.now), "d1");
	assert.deepEqual(ids(result.later), ["d2", "journal"]);
	assert.deepEqual(doneNames(result), []);
	assert.equal(result.isComplete, false);
});

test("a session that waits for its hour leaves its place to the next one", () => {
	const rows = [
		row("d2", local(2026, 6, 10, 8), { endedAt: local(2026, 6, 10, 8, 30) }),
	];
	const days = [twiceDaily, once];
	const now = local(2026, 6, 10, 9);
	const result = plan(days, rows, now);
	assert.equal(idOf(result.now), "d1");
	assert.deepEqual(ids(result.later), ["d2"]);
	assert.deepEqual(doneNames(result), ["d2"]);
	// Only waiting is left: nothing to do now, not even the journal, and the day is not over
	const waiting = plan(
		days,
		[...rows, row("d1", local(2026, 6, 10, 8, 50))],
		now,
		{ journal: { filled: 0, total: 2 } },
	);
	assert.equal(waiting.now, null);
	assert.equal(waiting.isComplete, false);
	assert.deepEqual(nextAvailable(waiting), {
		kind: "session",
		at: local(2026, 6, 10, 12, 30).getTime(),
	});
	assert.deepEqual(ids(waiting.later), ["d2", "journal"]);
	assert.equal(nextAvailable(result), null);
});

test("a delay that ends tomorrow no longer keeps the day open", () => {
	const rows = [
		row("d2", local(2026, 6, 10, 21), { endedAt: local(2026, 6, 10, 21, 30) }),
	];
	const result = plan([twiceDaily], rows, local(2026, 6, 10, 22));
	assert.equal(result.now, null);
	assert.equal(result.isComplete, true);
});

test("the day is over once everything is done, with what was done", () => {
	const rows = [
		row("d1", local(2026, 6, 10, 7)),
		row("d2", local(2026, 6, 10, 8)),
		row("d2", local(2026, 6, 10, 13)),
		// Yesterday's does not count
		row("w1", local(2026, 6, 9, 13)),
	];
	const result = plan([once, twiceDaily], rows, local(2026, 6, 10, 14), {
		journal: { filled: 3, total: 3 },
	});
	assert.equal(result.now, null);
	assert.deepEqual(result.later, []);
	assert.deepEqual(doneNames(result), ["d1", "d2", "d2", "day"]);
	assert.equal(result.isComplete, true);
	// Nothing expected and nothing done is not a day over
	assert.equal(plan([], [], local(2026, 6, 10)).isComplete, false);
	assert.equal(
		plan([], [], local(2026, 6, 10), { journal: { filled: 0, total: 0 } }).now,
		null,
	);
});

test("a day done n times a week comes when it is its turn, else it is only possible", () => {
	assert.deepEqual(
		[8, 9, 10, 11, 12, 13, 14].map((d) =>
			weeklyPace(2, null, `2026-06-${String(d).padStart(2, "0")}`),
		),
		[1, 1, 1, 2, 2, 2, 2],
	);
	// Active since Saturday: its share is spread over the two days left
	assert.equal(weeklyPace(2, "2026-06-13", "2026-06-13"), 1);
	assert.equal(weeklyPace(2, "2026-06-13", "2026-06-14"), 2);

	assert.equal(idOf(plan([twiceWeekly], [], local(2026, 6, 8)).now), "w1");
	const monday = [row("w1", local(2026, 6, 8, 9))];
	const tuesday = plan([twiceWeekly], monday, local(2026, 6, 9, 12));
	assert.equal(tuesday.now, null);
	assert.deepEqual(ids(tuesday.others), ["w1"]);
	const thursday = plan([twiceWeekly], monday, local(2026, 6, 11, 12));
	assert.equal(idOf(thursday.now), "w1");
	// Never twice the same day, and gone once the week is done
	const noGap = { ...twiceWeekly, minGapHours: null };
	const late = plan(
		[noGap],
		[row("w1", local(2026, 6, 14, 9))],
		local(2026, 6, 14, 12),
	);
	assert.equal(late.now, null);
	assert.equal(late.isComplete, true);
	assert.deepEqual(ids(late.others), ["w1"]);
	const over = plan(
		[noGap],
		[...monday, row("w1", local(2026, 6, 9, 9))],
		local(2026, 6, 10),
	);
	assert.deepEqual(ids(over.others), []);
});

test("a rotation alone proposes its next day, once a day", () => {
	const days = [...rotation, other];
	const rows = [
		row("r1", local(2026, 6, 8, 18)),
		row("r2", local(2026, 6, 9, 18)),
		// Another program's session does not move the rotation
		row("o1", local(2026, 6, 10, 8)),
	];
	const now = local(2026, 6, 10, 20);
	assert.equal(idOf(plan(days, rows, now).now), "r3");
	const after = plan(days, [...rows, row("r3", local(2026, 6, 10, 18))], now);
	assert.equal(after.now, null);
	assert.equal(after.isComplete, true);
	assert.deepEqual(ids(after.others), ["r1"]);
	// Beside days with a cadence, it is only possible: the day can end
	const mixed = plan(
		[once, ...rotation],
		[row("d1", local(2026, 6, 10, 9))],
		now,
	);
	assert.equal(mixed.isComplete, true);
	assert.deepEqual(ids(mixed.others), ["r1"]);
});

test("beside days that wait for their stage, a day without a cadence is not the next one", () => {
	const result = homeDay({
		now: local(2026, 6, 10, 20),
		days: rotation,
		items: [],
		activeProgramId: rotation[0].programId,
		hasCadence: true,
		sessions: [],
		journal: [],
	});
	assert.equal(result.now, null);
	assert.deepEqual(ids(result.later), []);
	assert.deepEqual(ids(result.others), ["r1"]);
});

test("a session under way today comes first, and is not offered twice", () => {
	const now = local(2026, 6, 10, 10);
	const open = row("d2", local(2026, 6, 10, 9, 40), { done: false });
	const result = plan([once, twiceDaily], [open], now);
	assert.equal(result.now?.kind, "resume");
	assert.deepEqual(ids(result.later), ["d1"]);
	// Yesterday's abandoned session is not under way
	const old = row("d2", local(2026, 6, 9, 9), { done: false });
	assert.equal(idOf(plan([once, twiceDaily], [old], now).now), "d1");
	// Nor one whose day was done since
	const doneSince = row("d2", local(2026, 6, 10, 9, 50));
	assert.equal(
		idOf(plan([once, twiceDaily], [open, doneSince], now).now),
		"d1",
	);
	// A free session outside the program is resumed too
	const free = row(null, local(2026, 6, 10, 9), { done: false });
	const withFree = plan([once], [free], now);
	assert.equal(withFree.now?.kind, "resume");
	assert.deepEqual(ids(withFree.later), ["d1"]);
});

test("before « Commencer », nothing is expected and everything stays possible", () => {
	const now = local(2026, 6, 8, 10);
	const options = { isNotStarted: true, journal: { filled: 0, total: 2 } };
	const result = plan([once, twiceWeekly], [], now, options);
	assert.equal(result.now, null);
	assert.deepEqual(result.later, []);
	assert.deepEqual(ids(result.others), ["d1", "w1", "journal"]);
	assert.equal(result.isComplete, false);
	const open = row("d1", local(2026, 6, 8, 9), { done: false });
	assert.equal(plan([once], [open], now, options).now?.kind, "resume");
});

const morning = { moment: "morning" as const, filled: 0, total: 4 };
const evening = { moment: "evening" as const, filled: 0, total: 3 };

test("the morning's questions come first until noon, then after the sessions", () => {
	const at = (hour: number, parts: JournalProgress[]) =>
		plan([once], [], local(2026, 6, 10, hour), { parts });
	const early = at(8, [morning]);
	assert.equal(early.now?.kind, "journal");
	assert.deepEqual(ids(early.later), ["d1"]);
	const afternoon = at(13, [morning]);
	assert.equal(idOf(afternoon.now), "d1");
	assert.deepEqual(ids(afternoon.later), ["journal"]);
	const noted = at(8, [{ ...morning, filled: 4 }]);
	assert.equal(idOf(noted.now), "d1");
	assert.deepEqual(doneNames(noted), ["morning"]);
});

test("the evening's questions wait for the evening, and keep the day open", () => {
	const rows = [row("d1", local(2026, 6, 10, 8))];
	const parts = [{ ...morning, filled: 4 }, evening];
	const afternoon = plan([once], rows, local(2026, 6, 10, 15), { parts });
	assert.equal(afternoon.now, null);
	assert.equal(afternoon.isComplete, false);
	assert.deepEqual(nextAvailable(afternoon), { kind: "evening" });
	const night = plan([once], rows, local(2026, 6, 10, 18), { parts });
	assert.equal(night.now?.kind, "journal");
	// Without a session today, nothing is asked in the evening
	const none = plan([once], rows, local(2026, 6, 10, 18), {
		parts: [parts[0], { ...evening, total: 0 }],
	});
	assert.equal(none.isComplete, true);
});

test("the questions about the sessions make the evening, with those that depend on them", () => {
	const daily = { id: "a" };
	const session = { id: "b", ask_on_session_day: true };
	const after = { id: "c", ask_after_program_day_id: "d1" };
	const chained = { id: "d", ask_if_indicator_id: "b" };
	const chainedMorning = { id: "e", ask_if_indicator_id: "a" };
	const all = [daily, session, after, chained, chainedMorning];
	assert.deepEqual(all.map(journalMomentOf(all)), [
		"morning",
		"evening",
		"evening",
		"evening",
		"morning",
	]);
	// Not divided when all the questions are of one kind
	assert.equal(journalMomentOf([daily])(daily), "day");
	assert.equal(journalMomentOf([session])(session), "day");
});

test("three minutes: the user's short days first, then what is due and fits", () => {
	const short = day({ id: "s1", name: "Version courte" });
	const long = day({ id: "s2", name: "Version longue" });
	const days = [once, twiceDaily, short, long];
	const minutes = new Map([
		["d1", 3],
		["d2", 2],
		["s1", 3],
		["s2", 12],
	]);
	const now = local(2026, 6, 10, 9);
	const list = (rows: SessionRow[], doneToday: string[] = []) =>
		shortDays({
			days,
			items: dueToday(days, sessionFacts(rows), now),
			doneToday: new Set(doneToday),
			minutesOf: (id) => minutes.get(id) ?? null,
		}).map((item) => item.id);
	assert.deepEqual(list([]), ["s1", "d1", "d2"]);
	// Not what is already done, nor what waits for its hour
	assert.deepEqual(
		list(
			[
				row("d1", local(2026, 6, 10, 8)),
				row("d2", local(2026, 6, 10, 8)),
				row("s1", local(2026, 6, 10, 8)),
			],
			["d1", "d2", "s1"],
		),
		[],
	);
	// A day expected a few times a week is not proposed twice the same day
	const weekly = day({ id: "w1", cadence: "per_week", count: 5 });
	const ofWeek = (rows: SessionRow[], doneToday: string[]) =>
		shortDays({
			days: [weekly],
			items: dueToday([weekly], sessionFacts(rows), now),
			doneToday: new Set(doneToday),
			minutesOf: () => 2,
		}).length;
	assert.equal(ofWeek([], []), 1);
	assert.equal(ofWeek([row("w1", local(2026, 6, 10, 8))], ["w1"]), 0);
});

test("three days without a trace are asked about, never two, nor without something daily", () => {
	const gap = (traceDays: string[], overrides = {}) =>
		traceGap({
			today: "2026-06-10",
			traceDays,
			startedOn: null,
			expectsDaily: true,
			...overrides,
		});
	assert.deepEqual(gap(["2026-06-06", "2026-06-02"]), {
		lastDay: "2026-06-06",
		days: 3,
	});
	assert.equal(gap(["2026-06-07"]), null);
	assert.equal(gap(["2026-06-01", "2026-06-10"]), null);
	assert.equal(gap(["2026-06-01"], { expectsDaily: false }), null);
	// Nothing ever noted: only a started program makes it a gap, from its start
	assert.equal(gap([]), null);
	assert.deepEqual(gap([], { startedOn: "2026-06-07" }), {
		lastDay: "2026-06-06",
		days: 3,
	});
	assert.equal(gap(["2026-05-01"], { startedOn: "2026-06-09" }), null);
});

test("which time of the day or of the week it is", () => {
	const now = local(2026, 6, 10, 13);
	const text = (day: ActiveDay, rows: SessionRow[]) =>
		occurrenceText(dueToday([day], sessionFacts(rows), now)[0]);
	assert.equal(text(once, []), null);
	assert.equal(text(twiceDaily, []), "1re sur 2 aujourd’hui");
	assert.equal(
		text(twiceDaily, [row("d2", local(2026, 6, 10, 8))]),
		"2e sur 2 aujourd’hui",
	);
	assert.equal(
		text(twiceWeekly, [row("w1", local(2026, 6, 8, 8))]),
		"2e sur 2 cette semaine",
	);
});

test("the journal in words", () => {
	assert.equal(journalText({ filled: 0, total: 3 }), "3 questions");
	assert.equal(journalText({ filled: 0, total: 1 }), "1 question");
	assert.equal(journalText({ filled: 1, total: 3 }), "2 questions restantes");
	assert.equal(journalText({ filled: 2, total: 3 }), "1 question restante");
});

const stages = [
	{ id: "b", name: "Phase 2 : suite", position: 1 },
	{ id: "a", name: "Phase 1 : départ", position: 0 },
];

test("where the user is: the stage, out of how many, and the week in it", () => {
	const active = {
		status: "active" as const,
		stageId: "a",
		stageName: "Phase 1 : départ",
		daysInStage: 7,
	};
	assert.deepEqual(programPosition(stages, active), {
		title: "Phase 1 sur 2 · semaine 1",
		name: "Départ",
		steps: ["current", "upcoming"],
	});
	assert.equal(
		programPosition(stages, { ...active, daysInStage: 8 })?.title,
		"Phase 1 sur 2 · semaine 2",
	);
	const named = [{ id: "a", name: "Base", position: 0 }];
	assert.deepEqual(programPosition(named, active), {
		title: "Étape 1 sur 1 · semaine 1",
		name: "Base",
		steps: ["current"],
	});
	// The stage was deleted: its name is all that is left
	assert.equal(
		programPosition(stages, { ...active, stageId: null })?.title,
		"Phase 1 : départ · semaine 1",
	);
	const none = { stageId: null, stageName: null, daysInStage: null };
	assert.equal(
		programPosition(stages, { ...none, status: "not_started" }),
		null,
	);
	assert.deepEqual(programPosition(stages, { ...none, status: "finished" }), {
		title: "Programme terminé",
		name: null,
		steps: ["past", "past"],
	});
});

test("a stage's name without the number already said", () => {
	assert.equal(stageShortName("Phase 1 : départ", 1), "Départ");
	assert.equal(stageShortName("Étape 2 – suite", 2), "Suite");
	assert.equal(stageShortName("Phase 1", 1), null);
	// Another number is part of the name
	assert.equal(stageShortName("Phase 10 : fin", 1), "Phase 10 : fin");
	assert.equal(stageShortName("Reprise", 1), "Reprise");
});

test("the screen speaks of the program under way, else of the one to start", () => {
	const item = (
		status: "not_started" | "active" | "finished",
		stages: string[] = ["a"],
	) => ({
		pathway: { stages },
		overview: { state: { status } },
	});
	const [ready, active, finished] = [
		item("not_started"),
		item("active"),
		item("finished"),
	];
	// A parallel program under way never hides that the main one waits to be started
	assert.equal(shownPathway([ready, active]), ready);
	assert.equal(shownPathway([active, ready]), active);
	assert.equal(shownPathway([finished, ready, active]), active);
	assert.equal(shownPathway([finished, ready]), ready);
	assert.equal(shownPathway([finished]), finished);
	// Without a stage there is nothing to start: it hides nothing
	assert.equal(shownPathway([item("not_started", []), active]), active);
	assert.equal(shownPathway([]), null);
});

test("the current stage in one line, with only what it has", () => {
	assert.equal(
		stageLineText({ daysInStage: 2 }, 21, { met: 1, total: 3 }),
		"Jour 2 sur environ 21 · 1 condition sur 3 remplie",
	);
	assert.equal(
		stageLineText({ daysInStage: 30 }, null, { met: 2, total: 3 }),
		"Jour 30 · 2 conditions sur 3 remplies",
	);
	assert.equal(
		stageLineText({ daysInStage: 1 }, 14, { met: 0, total: 0 }),
		"Jour 1 sur environ 14",
	);
	assert.equal(stageLineText({ daysInStage: null }, null, null), "");
});

test("the week runs Monday to Sunday, whatever the day", () => {
	const week = [
		"2026-06-08",
		"2026-06-09",
		"2026-06-10",
		"2026-06-11",
		"2026-06-12",
		"2026-06-13",
		"2026-06-14",
	];
	assert.deepEqual(weekDays("2026-06-08"), week);
	assert.deepEqual(weekDays("2026-06-14"), week);
	// Across the end of October's daylight saving change in Paris
	assert.deepEqual(weekDays("2026-10-25").slice(5), [
		"2026-10-24",
		"2026-10-25",
	]);
});

test("the sentence under the week: the streak, else the active days of the week", () => {
	const today = "2026-06-10";
	const statuses = (rows: SessionRow[]) =>
		dayStatuses("2026-05-12", today, sessionFacts(rows), [], []);
	assert.equal(
		regularityText(statuses([]), today),
		"Pas encore de jour actif cette semaine",
	);
	// Friday and Monday: no streak of two, one active day this week
	assert.equal(
		regularityText(
			statuses([row(null, local(2026, 6, 5)), row(null, local(2026, 6, 8))]),
			today,
		),
		"1 jour actif cette semaine",
	);
	// Monday and Wednesday, today: one day in a row only
	assert.equal(
		regularityText(
			statuses([row(null, local(2026, 6, 8)), row(null, local(2026, 6, 10))]),
			today,
		),
		"2 jours actifs cette semaine",
	);
	// Sunday to Tuesday: a streak of three up to yesterday, with the last 30 days
	assert.equal(
		regularityText(
			statuses([7, 8, 9].map((d) => row(null, local(2026, 6, d)))),
			today,
		),
		"Série de 3 jours · 3 jours actifs sur 30",
	);
	// A session not done is not an active day
	assert.equal(
		regularityText(
			statuses([row(null, local(2026, 6, 9), { done: false })]),
			today,
		),
		"Pas encore de jour actif cette semaine",
	);
});

test("a brand-new account is empty until it has exercises, a session, an indicator or a pathway", () => {
	const fresh = [
		{ archived_at: null, program_days: [{ slots: [{ count: 0 }] }] },
	];
	const empty = {
		programs: fresh,
		sessionCount: 0,
		indicatorCount: 0,
		pathwayCount: 0,
	};
	assert.equal(isEmptyHome(empty), true);
	assert.equal(isEmptyHome({ ...empty, programs: [] }), true);
	assert.equal(
		isEmptyHome({
			...empty,
			programs: [{ program_days: [{ slots: [{ count: 3 }] }] }],
		}),
		false,
	);
	// The exercises of an archived program are not followed
	assert.equal(
		isEmptyHome({
			...empty,
			programs: [
				{
					archived_at: "2026-06-01T10:00:00Z",
					program_days: [{ slots: [{ count: 3 }] }],
				},
			],
		}),
		true,
	);
	assert.equal(isEmptyHome({ ...empty, sessionCount: 1 }), false);
	assert.equal(isEmptyHome({ ...empty, indicatorCount: 1 }), false);
	assert.equal(isEmptyHome({ ...empty, pathwayCount: 1 }), false);
});

test("a name two tasks share", () => {
	const days = [
		once,
		{ ...twiceWeekly, name: "Routine A", programName: "Programme B" },
		...rotation,
	];
	const result = plan(days, [], local(2026, 6, 10));
	assert.deepEqual([...sharedNames(result)], ["Routine A"]);
	assert.deepEqual(
		[...sharedNames(plan([once, ...rotation], [], local(2026, 6, 10)))],
		[],
	);
});
