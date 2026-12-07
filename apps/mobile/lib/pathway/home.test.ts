import assert from "node:assert/strict";
import { test } from "node:test";

import { dueToday } from "./cadence.ts";
import {
	dailyText,
	homePlan,
	sharedNames,
	isEmptyHome,
	journalText,
	regularityText,
	stageLineText,
	todayLabel,
	weekDays,
	weekDots,
	weekDotsLabel,
	weeklyText,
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
	journal = null as { filled: number; total: number } | null,
) {
	return homePlan({
		days,
		items: dueToday(days, sessionFacts(rows), now),
		activeProgramId: "p",
		sessions: rows,
		journal,
	});
}

test("the home splits the days done every day, every week, and the rotation", () => {
	const days = [once, twiceWeekly, ...rotation, other];
	const result = plan(days, [], local(2026, 6, 10, 9), { filled: 1, total: 3 });
	assert.deepEqual(
		result.daily.map((item) => item.dayId),
		["d1"],
	);
	assert.deepEqual(
		result.weekly.map((item) => item.dayId),
		["w1"],
	);
	// The weekly day stays out of today's count: one daily day and the journal
	assert.deepEqual(result.today, { done: 0, total: 2 });
	assert.equal(result.next?.id, "r1");
	assert.equal(todayLabel(result.today), "Aujourd’hui · 0 sur 2");
});

test("today counts rows, not sessions: a day twice a day is one row", () => {
	const rows = [
		row("d1", local(2026, 6, 10, 7)),
		row("d2", local(2026, 6, 10, 8), { endedAt: local(2026, 6, 10, 8, 30) }),
	];
	const days = [once, twiceDaily];
	const half = plan(days, rows, local(2026, 6, 10, 10), {
		filled: 3,
		total: 3,
	});
	assert.deepEqual(half.today, { done: 2, total: 3 });
	const all = plan(
		days,
		[...rows, row("d2", local(2026, 6, 10, 13))],
		local(2026, 6, 10, 14),
		{ filled: 3, total: 3 },
	);
	assert.deepEqual(all.today, { done: 3, total: 3 });
	assert.equal(todayLabel(all.today), "Aujourd’hui · tout est fait");
	// A weekly day done or not never changes it
	const withWeekly = plan(
		[...days, twiceWeekly],
		[...rows, row("d2", local(2026, 6, 10, 13))],
		local(2026, 6, 10, 14),
		{ filled: 3, total: 3 },
	);
	assert.deepEqual(withWeekly.today, { done: 3, total: 3 });
});

test("nothing due today: no row, the label stays plain", () => {
	const result = plan([...rotation], [], local(2026, 6, 10));
	assert.deepEqual(result.today, { done: 0, total: 0 });
	assert.equal(result.journal, null);
	assert.equal(todayLabel(result.today), "Aujourd’hui");
	// A journal without an indicator is no row either
	assert.equal(
		plan([], [], local(2026, 6, 10), { filled: 0, total: 0 }).today.total,
		0,
	);
});

test("the rotation follows the active program's days without a cadence", () => {
	const days = [once, ...rotation, other];
	const rows = [
		row("r1", local(2026, 6, 8, 18)),
		row("r2", local(2026, 6, 9, 18)),
		// Another program's session and a daily day's do not move the rotation
		row("o1", local(2026, 6, 10, 8)),
		row("d1", local(2026, 6, 10, 9)),
	];
	assert.equal(plan(days, rows, local(2026, 6, 10, 20)).next?.id, "r3");
	assert.equal(
		plan(
			days,
			[...rows, row("r3", local(2026, 6, 10, 18))],
			local(2026, 6, 10, 20),
		).next?.id,
		"r1",
	);
	// Without a free day in the active program, nothing is suggested
	assert.equal(plan([once, other], [], local(2026, 6, 10)).next, null);
	const none = homePlan({
		days: rotation,
		items: [],
		activeProgramId: null,
		sessions: [],
		journal: null,
	});
	assert.equal(none.next, null);
});

test("a daily day in words: count, done, and the minimum delay", () => {
	const now = local(2026, 6, 10, 10);
	const [single] = dueToday([once], [], now);
	assert.equal(dailyText(single, now), "Tous les jours");
	const [none] = dueToday([twiceDaily], [], now);
	assert.equal(dailyText(none, now), "2 fois par jour");
	const facts = sessionFacts([
		row("d2", local(2026, 6, 10, 8), { endedAt: local(2026, 6, 10, 8, 30) }),
	]);
	const [waiting] = dueToday([twiceDaily], facts, now);
	assert.equal(waiting.status, "waiting");
	assert.equal(
		dailyText(waiting, now),
		"2 fois par jour · 1 faite · disponible à 12\u00a0h\u00a030",
	);
	const [available] = dueToday([twiceDaily], facts, local(2026, 6, 10, 13));
	assert.equal(dailyText(available, now), "2 fois par jour · 1 faite");
	const [done] = dueToday(
		[twiceDaily],
		sessionFacts([
			row("d2", local(2026, 6, 10, 8)),
			row("d2", local(2026, 6, 10, 12, 30)),
		]),
		local(2026, 6, 10, 13),
	);
	assert.equal(dailyText(done, now), "2 fois par jour · 2 faites");
});

test("a weekly day in words and dots: 0, 1 then 2 of 2", () => {
	const states = [
		{
			rows: [],
			now: local(2026, 6, 8, 9),
			text: "2 fois par semaine · quand tu veux",
			dots: 0,
		},
		{
			rows: [
				row("w1", local(2026, 6, 8, 9), { endedAt: local(2026, 6, 8, 10) }),
			],
			now: local(2026, 6, 9, 9),
			text: "2 fois par semaine · disponible demain à 10\u00a0h",
			dots: 1,
		},
		{
			rows: [
				row("w1", local(2026, 6, 8, 9), { endedAt: local(2026, 6, 8, 10) }),
			],
			now: local(2026, 6, 10, 11),
			text: "2 fois par semaine · quand tu veux",
			dots: 1,
		},
		{
			rows: [
				row("w1", local(2026, 6, 8, 9)),
				row("w1", local(2026, 6, 10, 11)),
			],
			now: local(2026, 6, 10, 20),
			text: "2 fois par semaine · fait cette semaine",
			dots: 2,
		},
	];
	for (const state of states) {
		const [item] = dueToday([twiceWeekly], sessionFacts(state.rows), state.now);
		assert.equal(weeklyText(item, state.now), state.text);
		assert.deepEqual(weekDots(item), { done: state.dots, total: 2 });
	}
	const [one] = dueToday(
		[twiceWeekly],
		sessionFacts([row("w1", local(2026, 6, 8, 9))]),
		local(2026, 6, 12),
	);
	assert.equal(weekDotsLabel(one), "1 séance faite sur 2 cette semaine");
	const [zero] = dueToday([twiceWeekly], [], local(2026, 6, 12));
	assert.equal(weekDotsLabel(zero), "0 séance faite sur 2 cette semaine");
	// A third session in the week fills no fourth dot
	const [extra] = dueToday(
		[{ ...twiceWeekly, minGapHours: null }],
		sessionFacts([8, 9, 10].map((d) => row("w1", local(2026, 6, d)))),
		local(2026, 6, 10, 20),
	);
	assert.deepEqual(weekDots(extra), { done: 2, total: 2 });
	assert.equal(weekDotsLabel(extra), "2 séances faites sur 2 cette semaine");
	// A day that became active on Thursday expects its share: one dot
	const [late] = dueToday(
		[{ ...twiceWeekly, activeSince: "2026-06-11" }],
		[],
		local(2026, 6, 12),
	);
	assert.deepEqual(weekDots(late), { done: 0, total: 2 });
	const [lateSunday] = dueToday(
		[{ ...twiceWeekly, activeSince: "2026-06-14" }],
		[],
		local(2026, 6, 14),
	);
	assert.deepEqual(weekDots(lateSunday), { done: 0, total: 1 });
	assert.equal(
		weeklyText(lateSunday, local(2026, 6, 14)),
		"2 fois par semaine · quand tu veux",
	);
});

test("the journal row in words", () => {
	assert.equal(journalText({ filled: 0, total: 3 }), "3 indicateurs à noter");
	assert.equal(journalText({ filled: 0, total: 1 }), "1 indicateur à noter");
	assert.equal(journalText({ filled: 1, total: 3 }), "1 sur 3 renseigné");
	assert.equal(journalText({ filled: 3, total: 3 }), "3 sur 3 renseignés");
});

test("the current stage in one line, with only what it has", () => {
	assert.equal(
		stageLineText({ daysInStage: 2 }, 21, { met: 1, total: 3 }),
		"Jour 2 sur environ 21 · 1 critère sur 3 rempli",
	);
	assert.equal(
		stageLineText({ daysInStage: 30 }, null, { met: 2, total: 3 }),
		"Jour 30 · 2 critères sur 3 remplis",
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

test("a day name shared by two rows shows its program", () => {
	const days = [
		once,
		{ ...twiceWeekly, name: "Routine A", programName: "Programme B" },
		day({ id: "w2", name: "Jour 3", cadence: "per_week", count: 1 }),
		...rotation,
	];
	const result = plan(days, [], local(2026, 6, 10));
	assert.deepEqual([...sharedNames(result)], ["Routine A"]);
	assert.deepEqual(
		[...sharedNames(plan([once, ...rotation], [], local(2026, 6, 10)))],
		[],
	);
	// The next day counts too
	assert.deepEqual(
		[
			...sharedNames(
				plan(
					[{ ...once, name: "Jour A" }, ...rotation],
					[],
					local(2026, 6, 10),
				),
			),
		],
		["Jour A"],
	);
});
