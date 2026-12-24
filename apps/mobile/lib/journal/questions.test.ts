import assert from "node:assert/strict";
import { test } from "node:test";

import {
	groupLabel,
	isEvening,
	isOptional,
	routineIndicators,
	type Indicator,
} from "./indicators.ts";
import {
	journalDay,
	keptSkips,
	nextQuestion,
	openingSection,
	scaleColumns,
	unanswered,
} from "./questions.ts";
import { dayStatuses } from "../pathway/streaks.ts";
import type { Entry } from "./values.ts";

// 2026-12-21 is a Monday
const DAY = "2026-12-23";
const MONDAY = "2026-12-21";

const indicator = (
	id: string,
	position: number,
	extra: Partial<Indicator> = {},
): Indicator => ({
	id,
	name: id,
	kind: "scale",
	min_value: 0,
	max_value: 10,
	unit: null,
	choices: [],
	group_name: null,
	cadence: "daily",
	lower_is_better: null,
	position,
	archived_at: null,
	pinned: false,
	...extra,
});

const entry = (indicator_id: string, entry_date: string, value = 1): Entry => ({
	indicator_id,
	entry_date,
	value_number: value,
	value_text: null,
});

const ids = (list: { id: string }[]) => list.map((item) => item.id);

test("a day asks its own questions by group, then the week's, the checks apart", () => {
	const indicators = [
		indicator("a", 1, { group_name: "G1" }),
		indicator("b", 2, { group_name: "G2" }),
		indicator("c", 3, { group_name: "G1" }),
		indicator("w", 4, { cadence: "weekly" }),
		indicator("p", 5, { cadence: "periodic", interval_days: 28 }),
		indicator("q", 6, { cadence: "periodic", interval_days: 28 }),
		indicator("old", 7, { archived_at: "2026-01-01T00:00:00Z" }),
		indicator("over", 8, { ask_until: "2026-12-22" }),
		indicator("session", 9, { ask_on_session_day: true }),
	];
	const ctx = { sessions: [], entries: [] };
	const noted = [{ indicator_id: "q", entry_date: "2026-12-10" }];
	const asked = journalDay(indicators, DAY, ctx, noted);
	assert.deepEqual(ids(asked.day), ["a", "c", "b", "w"]);
	assert.deepEqual(ids(asked.checks), ["p"]);
	assert.equal(asked.periodic.length, 2);
	// The history of the checks not read yet: none looks open
	assert.deepEqual(journalDay(indicators, DAY, ctx, null).checks, []);
});

test("a question that depends on a yes joins the list right after it", () => {
	const indicators = [
		indicator("yes", 1, { kind: "yes_no" }),
		indicator("detail", 2, { ask_if_indicator_id: "yes" }),
		indicator("last", 3),
	];
	const next = (value: number) => {
		const entries = [entry("yes", DAY, value)];
		const asked = journalDay(indicators, DAY, { sessions: [], entries }, []);
		return nextQuestion(asked.day, unanswered(asked.day, entries, DAY), "yes")
			?.id;
	};
	assert.equal(next(1), "detail");
	assert.equal(next(0), "last");
});

test("a weekly question is answered by the Monday of its week", () => {
	const weekly = [indicator("w", 1, { cadence: "weekly" })];
	assert.equal(unanswered(weekly, [entry("w", MONDAY)], DAY).length, 0);
	assert.equal(unanswered(weekly, [entry("w", DAY)], DAY).length, 1);
});

test("the next question skips the answered ones, comes back once, then ends", () => {
	const list = ["a", "b", "c", "d"].map((id, i) => indicator(id, i));
	const open = (...left: string[]) => left.map((id) => ({ id }));
	assert.equal(nextQuestion(list, open("b", "d"), null)?.id, "b");
	assert.equal(nextQuestion(list, open("b", "d"), "b")?.id, "d");
	// "a" could not be saved: it is asked again at the end
	assert.equal(nextQuestion(list, open("a"), "d")?.id, "a");
	assert.equal(nextQuestion(list, open("d"), "d")?.id, "d");
	assert.equal(nextQuestion(list, [], "d"), null);
	// A question no longer asked: from the start
	assert.equal(nextQuestion(list, open("c"), "gone")?.id, "c");
});

test("a scale takes even rows of large cases", () => {
	assert.equal(scaleColumns(5, false), 5);
	assert.equal(scaleColumns(10, false), 5);
	assert.equal(scaleColumns(11, false), 6);
	assert.equal(scaleColumns(21, false), 6);
	assert.equal(scaleColumns(11, true), 4);
});

test("skipped questions are remembered two weeks, whatever the device had stored", () => {
	assert.deepEqual(
		keptSkips(["a|2026-12-23", "a|2026-12-23", "b|2026-12-08", 3, "c"], DAY),
		["a|2026-12-23"],
	);
	assert.deepEqual(keptSkips("broken", DAY), []);
});

test("a day has its morning, its evening and its folded details", () => {
	const indicators = [
		indicator("effort", 1, { ask_on_session_day: true }),
		indicator("a", 2, { group_name: "Matin" }),
		indicator("b", 3, { group_name: "Jours de séance" }),
		indicator("c", 4, { group_name: "Soir" }),
		indicator("detail", 5, { group_name: "Matin · facultatif" }),
	];
	const calm = journalDay(indicators, DAY, { sessions: [], entries: [] }, []);
	assert.deepEqual(ids(calm.morning), ["a"]);
	assert.deepEqual(ids(calm.evening), ["b", "c"]);
	assert.deepEqual(ids(calm.day), ["a", "b", "c"]);
	assert.deepEqual(ids(calm.details), ["detail"]);
	const sessions = [{ programDayId: null, day: DAY, done: true }];
	const active = journalDay(indicators, DAY, { sessions, entries: [] }, []);
	assert.deepEqual(ids(active.evening), ["effort", "b", "c"]);
});

test("the opening questions follow the hour today, and the whole day otherwise", () => {
	const open = { morning: 2, evening: 1 };
	assert.equal(openingSection(true, open, true, 7), "morning");
	assert.equal(openingSection(true, open, true, 18), "evening");
	// No session that day: the evening asks nothing, the morning missed is offered
	assert.equal(
		openingSection(true, { morning: 2, evening: 0 }, true, 21),
		"morning",
	);
	assert.equal(
		openingSection(true, { morning: 0, evening: 0 }, true, 21),
		"evening",
	);
	assert.equal(openingSection(true, open, false, 21), "day");
	assert.equal(openingSection(false, open, true, 21), "day");
});

test("a question that depends on one of the evening goes with it", () => {
	const indicators = [
		indicator("m", 1),
		indicator("e", 2, { group_name: "Jours de séance" }),
		indicator("child", 3, {
			ask_if_indicator_id: "e",
			group_name: "G",
		}),
	];
	const entries = [entry("e", DAY, 1)];
	const asked = journalDay(indicators, DAY, { sessions: [], entries }, []);
	assert.deepEqual(ids(asked.morning), ["m"]);
	assert.deepEqual(ids(asked.evening), ["e", "child"]);
});

test("a group « … · facultatif » is never expected, whatever its case", () => {
	assert.ok(isOptional({ group_name: "Matin · facultatif" }));
	assert.ok(isOptional({ group_name: " Matin ·Facultatif " }));
	assert.ok(!isOptional({ group_name: "Matin" }));
	assert.ok(!isOptional({ group_name: null }));
	assert.equal(groupLabel("Matin · facultatif"), "Matin");
	assert.equal(groupLabel("Matin"), "Matin");
	assert.equal(groupLabel("  "), null);
	const list = [
		indicator("a", 1),
		indicator("detail", 2, { group_name: "Matin · facultatif" }),
	];
	assert.deepEqual(ids(routineIndicators(list)), ["a"]);
});

test("a question goes with the one it depends on, and a week's with its moment", () => {
	const indicators = [
		indicator("a", 1, { group_name: "Matin" }),
		indicator("effort", 2, { ask_on_session_day: true }),
		indicator("then", 3, { ask_if_indicator_id: "effort" }),
		indicator("deeper", 4, { ask_if_indicator_id: "then" }),
		indicator("w", 5, { cadence: "weekly", group_name: "Soir" }),
	];
	assert.deepEqual(
		indicators.filter((item) => isEvening(item, indicators)).map((i) => i.id),
		["effort", "then", "deeper", "w"],
	);
	const calm = journalDay(indicators, DAY, { sessions: [], entries: [] }, []);
	assert.deepEqual(ids(calm.morning), ["a"]);
	assert.deepEqual(ids(calm.evening), ["w"]);
	// Two dependent on each other never loop
	const loop = [
		indicator("x", 1, { ask_if_indicator_id: "y" }),
		indicator("y", 2, { ask_if_indicator_id: "x" }),
	];
	assert.equal(isEvening(loop[0], loop), false);
});

test("the day has two moments only when each asks something, details aside", () => {
	const isDivided = (...groups: string[]) =>
		journalDay(
			groups.map((group_name, i) => indicator(`i${i}`, i, { group_name })),
			DAY,
			{ sessions: [], entries: [] },
			[],
		).isDivided;
	assert.equal(isDivided("Matin", "Soir"), true);
	assert.equal(isDivided("Matin", "Matin"), false);
	assert.equal(isDivided("Soir", "Soir"), false);
	assert.equal(isDivided("Matin", "Soir · facultatif"), false);
});

test("a conditional question already answered stays once its condition no longer holds", () => {
	const indicators = [
		indicator("yes", 1, { kind: "yes_no" }),
		indicator("then", 2, { ask_if_indicator_id: "yes" }),
	];
	const entries = [entry("yes", DAY, 0), entry("then", DAY, 4)];
	const asked = journalDay(indicators, DAY, { sessions: [], entries }, []);
	assert.deepEqual(ids(asked.day), ["yes", "then"]);
});

test("a day is fully noted without its details, and a detail alone still makes it active", () => {
	const indicators = [
		indicator("a", 1, { group_name: "Matin" }),
		indicator("detail", 2, { group_name: "Matin · facultatif" }),
	];
	const statusOf = (id: string) =>
		dayStatuses(DAY, DAY, [], indicators, [entry(id, DAY)])[0];
	assert.equal(statusOf("a").journalFilled, 1);
	assert.equal(statusOf("a").journalTotal, 1);
	assert.equal(statusOf("detail").journalFilled, 0);
	assert.equal(statusOf("detail").active, true);
});
