import assert from "node:assert/strict";
import { test } from "node:test";

import type { Entry } from "../journal/values.ts";
import {
	sessionFacts,
	type ActiveDay,
	type SessionRow,
} from "../pathway/model.ts";
import { dayStatuses } from "../pathway/streaks.ts";
import {
	goalCelebration,
	milestones,
	passageMilestone,
	recentMilestones,
	type MilestonePathway,
} from "./milestones.ts";
import {
	celebration,
	movementsImproved,
	newRecords,
	personalRecords,
	recentRecords,
	showsTrophies,
	type RecordRow,
	type RecordSetRow,
} from "./records.ts";
import {
	regularity,
	regularityLines,
	watchHolds,
	withProgramStart,
	type RegularityIndicator,
} from "./regularity.ts";

// Every moment is built from local clock times: the tests mean the same thing in UTC, Paris and
// Auckland (CI runs them in the three). June has no daylight saving change in any of them.
// 8 June 2026 is a Monday; today is Wednesday 17 June.
const local = (day: number, hour = 12, minute = 0, month = 6) =>
	new Date(2026, month - 1, day, hour, minute);
const key = (day: number, month = 6) =>
	`2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const TODAY = key(17);

let nextId = 0;
function session(dayId: string, at: Date, done = true): SessionRow {
	nextId += 1;
	return {
		id: `s${nextId}`,
		program_day_id: dayId,
		date_session: at.toISOString(),
		ended_at: null,
		is_done: done,
	};
}

function programDay(overrides: Partial<ActiveDay> & { id: string }): ActiveDay {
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

const daily: RegularityIndicator = {
	id: "a",
	cadence: "daily",
	archived_at: null,
};

const entry = (indicatorId: string, day: string): Entry => ({
	indicator_id: indicatorId,
	entry_date: day,
	value_number: 3,
	value_text: null,
});

function compute(input: {
	days: ActiveDay[];
	sessions: SessionRow[];
	indicators?: RegularityIndicator[];
	entries?: Entry[];
	watch?: boolean;
}) {
	const facts = sessionFacts(input.sessions);
	const indicators = input.indicators ?? [];
	const entries = input.entries ?? [];
	return regularity({
		today: TODAY,
		days: input.days,
		sessions: facts,
		indicators,
		entries,
		statuses: dayStatuses(
			key(1, 5),
			TODAY,
			facts,
			indicators.map((indicator) => ({ ...indicator, archived_at: null })),
			entries,
		),
		watch: input.watch ?? false,
	});
}

// Regularity ---------------------------------------------------------------------------------------

test("a routine every day and the journal: a complete day, and complete days in a row", () => {
	const routine = programDay({ id: "r", cadence: "per_day", count: 1 });
	const sessions = [14, 15, 16, 17].map((day) => session("r", local(day, 22)));
	const entries = [14, 15, 16, 17].map((day) => entry("a", key(day)));
	const value = compute({
		days: [routine],
		sessions,
		indicators: [daily],
		entries,
	});
	assert.deepEqual(value.today, { expected: 2, done: 2, complete: true });
	assert.equal(value.dayStreak, 4);
	assert.equal(value.week, null);
	assert.deepEqual(regularityLines(value).slice(0, 2), [
		"Journée complète",
		"4 journées complètes d’affilée",
	]);
});

test("an optional question is never expected, answered or not", () => {
	const optional: RegularityIndicator = {
		...daily,
		id: "b",
		group_name: "Matin · facultatif",
	};
	const entries = [16, 17].map((day) => entry("a", key(day)));
	const without = compute({
		days: [],
		sessions: [],
		indicators: [daily],
		entries,
	});
	const unanswered = compute({
		days: [],
		sessions: [],
		indicators: [daily, optional],
		entries,
	});
	const answered = compute({
		days: [],
		sessions: [],
		indicators: [daily, optional],
		entries: [...entries, entry("b", key(17))],
	});
	assert.deepEqual(unanswered, without);
	assert.deepEqual(answered, without);
	assert.equal(without.today?.expected, 1);
});

test("today not complete yet: no miss, the streak runs up to yesterday", () => {
	const routine = programDay({ id: "r", cadence: "per_day", count: 2 });
	const sessions = [
		session("r", local(15, 8)),
		session("r", local(15, 20)),
		session("r", local(16, 8)),
		session("r", local(16, 20)),
		session("r", local(17, 8)),
	];
	const value = compute({ days: [routine], sessions });
	assert.deepEqual(value.today, { expected: 2, done: 1, complete: false });
	assert.equal(value.dayStreak, 2);
	assert.equal(regularityLines(value)[0], "Aujourd’hui : 1 sur 2");
	// Today is not counted among the days expected while it is not complete
	assert.equal(value.expectedDays, 29);
	assert.equal(value.completeDays, 2);
});

test("three times a week: a complete week, and complete weeks in a row", () => {
	const strength = programDay({ id: "f", cadence: "per_week", count: 3 });
	const sessions = [
		// Week of 1 June
		session("f", local(1)),
		session("f", local(3)),
		session("f", local(5)),
		// Week of 8 June: four sessions count as three
		session("f", local(8)),
		session("f", local(9)),
		session("f", local(10)),
		session("f", local(12)),
		// This week, so far
		session("f", local(15)),
		session("f", local(17)),
	];
	const value = compute({ days: [strength], sessions });
	assert.deepEqual(value.week, { expected: 3, done: 2, complete: false });
	assert.equal(value.weekStreak, 2);
	assert.equal(value.today, null);
	assert.deepEqual(regularityLines(value).slice(0, 2), [
		"2 sur 3 cette semaine",
		"2 semaines complètes d’affilée",
	]);
	const done = compute({
		days: [strength],
		sessions: [...sessions, session("f", local(17, 18))],
	});
	assert.equal(done.weekStreak, 3);
	assert.equal(
		regularityLines(done)[0],
		"Semaine complète · 3 sur 3 cette semaine",
	);
});

test("a watch rule that holds: only the facts, never a streak", () => {
	const routine = programDay({ id: "r", cadence: "per_day", count: 1 });
	const sessions = [14, 15, 16, 17].map((day) => session("r", local(day)));
	const value = compute({ days: [routine], sessions, watch: true });
	assert.equal(value.dayStreak, 0);
	const lines = regularityLines(value);
	assert.equal(
		lines.some((line) => line.includes("affilée")),
		false,
	);
	assert.deepEqual(lines, ["Journée complète", "4 jours actifs sur 30"]);
});

test("nothing is expected before a program or an indicator existed", () => {
	const routine = programDay({ id: "r", cadence: "per_day", count: 1 });
	const [started] = withProgramStart(
		[routine],
		[{ id: "p", created_at: local(16, 9).toISOString() }],
	);
	assert.equal(started.activeSince, key(16));
	const value = compute({
		days: [started],
		sessions: [session("r", local(16)), session("r", local(17))],
		indicators: [{ ...daily, created_at: local(17, 7).toISOString() }],
		entries: [entry("a", key(17))],
	});
	assert.equal(value.expectedDays, 2);
	assert.equal(value.completeDays, 2);
	assert.equal(value.dayStreak, 2);
	// A later activeSince stays
	const later = programDay({ ...routine, activeSince: key(17) });
	assert.equal(
		withProgramStart(
			[later],
			[{ id: "p", created_at: local(1).toISOString() }],
		)[0].activeSince,
		key(17),
	);
});

test("a plan without cadence: the active days alone", () => {
	const value = compute({
		days: [programDay({ id: "x" })],
		sessions: [session("x", local(10)), session("x", local(17))],
	});
	assert.equal(value.today, null);
	assert.equal(value.week, null);
	assert.deepEqual(regularityLines(value), ["2 jours actifs sur 30"]);
});

test("a watch rule holds when one of the stage's watch results is met", () => {
	const withWatch = (status: string) => ({
		overview: { evaluation: { watch: [{ status }] } },
	});
	assert.equal(watchHolds([withWatch("not_met")]), false);
	assert.equal(watchHolds([withWatch("not_met"), withWatch("met")]), true);
	assert.equal(watchHolds([{ overview: { evaluation: null } }]), false);
});

// Milestones ---------------------------------------------------------------------------------------

const pathway: MilestonePathway = {
	id: "pa",
	name: "Parcours A",
	stages: [
		{ id: "e1", position: 0, name: "Étape 1" },
		{ id: "e2", position: 1, name: "Étape 2" },
		{ id: "e3", position: 2, name: "Étape 3" },
	],
	transitions: [],
};

function transition(
	id: string,
	kind: MilestonePathway["transitions"][number]["kind"],
	from: string | null,
	to: string | null,
	day: string,
): MilestonePathway["transitions"][number] {
	return {
		id,
		from_stage_id: from,
		to_stage_id: to,
		to_stage_name: to
			? (pathway.stages.find((s) => s.id === to)?.name ?? null)
			: null,
		kind,
		effective_on: day,
		created_at: local(Number(day.slice(8)), 12).toISOString(),
	};
}

test("milestones: the stages passed forward and the goals achieved, newest first", () => {
	const items = milestones(
		[
			{
				...pathway,
				transitions: [
					transition("t1", "start", null, "e1", key(1)),
					transition("t2", "advance", "e1", "e2", key(5)),
					transition("t3", "retreat", "e2", "e1", key(8)),
					transition("t4", "jump", "e1", "e3", key(10)),
					transition("t5", "jump", "e3", "e2", key(11)),
					transition("t6", "finish", "e2", null, key(15)),
				],
			},
		],
		[
			// Marked at 23:30 local time: still that day, in every time zone
			{
				id: "g1",
				title: "Objectif A",
				achieved_at: local(12, 23, 30).toISOString(),
			},
			{ id: "g2", title: "Objectif B", achieved_at: null },
		],
	);
	assert.deepEqual(
		items.map((item) => [item.id, item.kind, item.day, item.title]),
		[
			["t6", "finish", key(15), "Parcours A"],
			["g1", "goal", key(12), "Objectif A"],
			["t4", "stage", key(10), "Étape 3"],
			["t2", "stage", key(5), "Étape 2"],
		],
	);
	assert.deepEqual(
		recentMilestones(items, TODAY, 7).map((item) => item.id),
		["t6", "g1"],
	);
});

test("the celebration of a passage and of a goal", () => {
	const passage = passageMilestone(
		pathway,
		transition("t", "advance", "e1", "e2", TODAY),
	);
	assert.equal(passage?.title, "Étape 2");
	assert.equal(
		passageMilestone(pathway, transition("t", "start", null, "e1", TODAY)),
		null,
	);
	assert.equal(goalCelebration("Objectif A").title, "Objectif atteint");
});

// Records ------------------------------------------------------------------------------------------

function set(overrides: Partial<RecordSetRow> = {}): RecordSetRow {
	return {
		kind: "working",
		reps: 0,
		weight: 0,
		duration_seconds: null,
		hold_seconds: null,
		distance_m: null,
		...overrides,
	};
}

function exercise(
	sessionId: string,
	day: number,
	sets: RecordSetRow[],
	movement: Partial<NonNullable<RecordRow["movement"]>> & { id?: string } = {},
): RecordRow {
	return {
		movement_id: movement.id ?? "m",
		session_id: sessionId,
		created_at: local(day, 23, 30).toISOString(),
		// Late in the evening: the record stays on that local day
		sessions: { date_session: local(day, 23, 30).toISOString() },
		movement: {
			name: movement.name ?? "Exercice B",
			measure: movement.measure ?? "reps",
			load_type: movement.load_type ?? "external",
		},
		logged_sets: sets,
	};
}

test("records by measure: load, best set, reps without a load, hold, duration, distance", () => {
	const rows = [
		exercise("s1", 10, [
			set({ kind: "warmup", reps: 5, weight: 100 }),
			set({ reps: 8, weight: 60 }),
			set({ reps: 3, weight: 70 }),
		]),
		exercise("s1", 10, [set({ reps: 15 })], { id: "n", name: "Exercice C" }),
		exercise(
			"s2",
			12,
			[set({ reps: 5, hold_seconds: 40 }), set({ reps: 5, hold_seconds: 45 })],
			{ id: "h", name: "Exercice D", load_type: "none" },
		),
		exercise("s2", 12, [set({ duration_seconds: 90 })], {
			id: "d",
			name: "Exercice E",
			measure: "duration",
		}),
		exercise("s2", 12, [set({ reps: 1, distance_m: 1500 })], {
			id: "k",
			name: "Exercice F",
		}),
		// An assistance is no load to beat
		exercise("s2", 12, [set({ reps: 6, weight: 20 })], {
			id: "a",
			name: "Exercice G",
			load_type: "assisted",
		}),
	];
	assert.deepEqual(
		personalRecords(rows).map((record) => [
			record.movementName,
			record.kind,
			record.text,
			record.day,
		]),
		[
			["Exercice B", "max_weight", "70 kg", key(10)],
			["Exercice B", "best_set", "60 kg × 8", key(10)],
			["Exercice C", "max_reps", "15 rép.", key(10)],
			["Exercice D", "max_reps", "5 rép.", key(12)],
			["Exercice D", "longest_hold", "45 s", key(12)],
			["Exercice E", "longest_duration", "1 min 30 s", key(12)],
			["Exercice F", "longest_distance", "1,5 km", key(12)],
		],
	);
	assert.deepEqual(
		recentRecords(personalRecords(rows), key(13), 2).map((r) => r.movementName),
		["Exercice D", "Exercice D", "Exercice E", "Exercice F"],
	);
});

test("counts the movements done better than ever before in the last days", () => {
	const rows = [
		exercise("s1", 2, [set({ reps: 5, hold_seconds: 40 })]),
		// Two records of one movement count once
		exercise("s2", 12, [set({ reps: 8, hold_seconds: 45 })]),
	];
	assert.equal(movementsImproved(rows, key(13), 7), 1);
	// Nothing before those days to compare with
	assert.equal(movementsImproved(rows, key(13), 30), 0);
	assert.equal(movementsImproved(rows, key(25), 7), 0);
});

test("a new record beats every earlier session; a first time or a tie sets none", () => {
	const rows = [
		exercise("s1", 10, [set({ reps: 5, hold_seconds: 40 })], {
			load_type: "none",
		}),
		exercise("s2", 12, [set({ reps: 5, hold_seconds: 45 })], {
			load_type: "none",
		}),
		exercise("s2", 12, [set({ reps: 10 })], { id: "new", name: "Exercice C" }),
	];
	const records = newRecords(rows, "s2");
	assert.deepEqual(
		records.map((record) => [record.kind, record.text, record.previousText]),
		[["longest_hold", "45 s", "40 s"]],
	);
	assert.equal(
		newRecords(
			[
				...rows,
				exercise("s3", 14, [set({ reps: 5, hold_seconds: 45 })], {
					load_type: "none",
				}),
			],
			"s3",
		).length,
		0,
	);
	const alert = celebration([], records);
	assert.equal(alert?.title, "Nouveau record");
	assert.equal(
		alert?.message,
		"Exercice B · Plus longue tenue : 45 s (avant : 40 s)",
	);
	assert.equal(celebration([], []), null);
	assert.equal(
		celebration(["Trophée d’or (A)"], records)?.title,
		"Nouveaux trophées et records 🏆",
	);
});

test("the strength trophies show once a movement that has some was done", () => {
	const trophies = [{ movement_id: "m", achieved: false }];
	assert.equal(showsTrophies(trophies, []), false);
	assert.equal(
		showsTrophies(trophies, [
			exercise("s", 10, [set({ kind: "warmup", reps: 5 })]),
		]),
		false,
	);
	assert.equal(
		showsTrophies(trophies, [
			exercise("s", 10, [set({ reps: 5, weight: 40 })]),
		]),
		true,
	);
	assert.equal(showsTrophies([{ movement_id: "x", achieved: true }], []), true);
});
