import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import { answerOf, averageText, followedIndicators } from "./better.ts";

const TODAY = "2026-06-17";

const indicator = (id: string, changes: Partial<Indicator> = {}): Indicator =>
	({
		id,
		name: id,
		kind: "scale",
		min_value: 0,
		max_value: 10,
		unit: null,
		choices: [],
		cadence: "daily",
		lower_is_better: true,
		position: 0,
		pinned: true,
		archived_at: null,
		...changes,
	}) as Indicator;

// One value a day (or a week), the last one today, oldest first
const values = (id: string, list: number[], step = 1): Entry[] =>
	list.map(
		(value, index) =>
			({
				indicator_id: id,
				entry_date: addDays(TODAY, -step * (list.length - 1 - index)),
				value_number: value,
				value_text: null,
				value_choices: null,
			}) as Entry,
	);
const days = (from: number, to: number) => [
	...Array<number>(7).fill(from),
	...Array<number>(7).fill(to),
];
const answer = (indicators: Indicator[], entries: Entry[]) =>
	answerOf(followedIndicators(indicators, entries, TODAY));

test("follows the direction the user gave", () => {
	assert.equal(answer([indicator("a")], values("a", days(7, 4))), "better");
	assert.equal(answer([indicator("a")], values("a", days(4, 7))), "worse");
	assert.equal(
		answer(
			[indicator("a", { lower_is_better: false })],
			values("a", days(4, 7)),
		),
		"better",
	);
});

test("a small move is stable, two opposite moves are mixed", () => {
	assert.equal(answer([indicator("a")], values("a", days(5, 4.8))), "steady");
	assert.equal(
		answer(
			[indicator("a"), indicator("b")],
			[...values("a", days(7, 4)), ...values("b", days(4, 7))],
		),
		"mixed",
	);
});

test("does not answer without enough values, or without a direction", () => {
	assert.equal(answer([indicator("a")], values("a", [7, 4])), "too_early");
	assert.equal(answer([indicator("a")], []), "too_early");
	assert.equal(
		answer(
			[indicator("a", { lower_is_better: null })],
			values("a", days(7, 4)),
		),
		"nothing",
	);
	assert.equal(answer([], []), "nothing");
});

test("a weekly indicator compares four weeks to its first four values", () => {
	const weekly = indicator("a", { cadence: "weekly" });
	const [followed] = followedIndicators(
		[weekly],
		values("a", [8, 8, 8, 8, 5, 5, 5, 5], 7),
		TODAY,
	);
	assert.equal(followed.start, 8);
	assert.equal(followed.current, 5);
	assert.equal(followed.startCount, 4);
	assert.equal(followed.currentCount, 4);
	assert.equal(followed.move, "good");
});

test("without a pinned indicator, the first ones with a direction and values", () => {
	const list = [
		indicator("late", { pinned: false, position: 5 }),
		indicator("empty", { pinned: false, position: 1 }),
		indicator("neutral", {
			pinned: false,
			position: 2,
			lower_is_better: null,
		}),
		indicator("first", { pinned: false, position: 3 }),
		indicator("old", { pinned: false, position: 0, archived_at: "2026-01-01" }),
	];
	const entries = ["late", "neutral", "first", "old"].flatMap((id) =>
		values(id, days(7, 4)),
	);
	assert.deepEqual(
		followedIndicators(list, entries, TODAY).map((f) => f.indicator.id),
		["first", "late"],
	);
});

test("writes an average with its unit, a yes / no as a share", () => {
	assert.equal(averageText({ kind: "scale", unit: null }, 3.14), "3,1");
	assert.equal(averageText({ kind: "number", unit: "kg" }, 72.5), "72,5 kg");
	assert.equal(averageText({ kind: "yes_no", unit: null }, 0.4), "40 % de oui");
});
