import assert from "node:assert/strict";
import { test } from "node:test";

import type { Indicator } from "./indicators.ts";
import {
	journalDay,
	nextQuestion,
	scaleColumns,
	unanswered,
} from "./questions.ts";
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

test("a day asks its own questions by group, the week and the checks apart", () => {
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
	assert.deepEqual(ids(asked.day), ["a", "c", "b"]);
	assert.deepEqual(ids(asked.week), ["w"]);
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
