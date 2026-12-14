// The advanced rules of a pathway: a rolling reference (mean or median of the days before, without the
// days a yes / no indicator marks), days in a row with an end condition, "A ou B" groups and a
// performance read only within the slot's tolerance. Neutral names only.
import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays } from "../journal/dates.ts";
import type { Entry } from "../journal/values.ts";
import {
	evaluateCriterion,
	evaluateStage,
	median,
	referenceOf,
	type EvalContext,
} from "./criteria.ts";
import {
	cleanCriterion,
	criterionDraft,
	criterionIssue,
	newCriterion,
} from "./document.ts";
import { criterionFromTexts, pathwayIssues } from "./editor-checks.ts";
import { orText, ruleText } from "./explain.ts";
import type { Criterion, CriterionGroup } from "./model.ts";

const TODAY = "2026-06-30";

function criterion(overrides: Partial<Criterion>): Criterion {
	return {
		id: "c1",
		stage_id: "e1",
		group_id: null,
		role: "watch",
		kind: "indicator",
		position: 0,
		label: "Message A",
		indicator_id: "a",
		aggregate: "consecutive_days",
		comparator: "gte",
		threshold: 2,
		reference: "baseline",
		window_days: 28,
		count_min: 2,
		count_max: null,
		min_entries: 1,
		program_day_id: null,
		session_measure: null,
		watch_action: "alert",
		confirmed_on: null,
		reference_mode: "absolute",
		reference_days: 7,
		reference_stat: "median",
		exclude_indicator_id: null,
		end_comparator: null,
		end_threshold: null,
		end_count: null,
		...overrides,
	};
}

const value = (indicatorId: string, date: string, number: number): Entry => ({
	indicator_id: indicatorId,
	entry_date: date,
	value_number: number,
	value_text: null,
});

/** Values of indicator "a" from `from`, one a day */
const series = (from: string, values: (number | null)[]) =>
	values.flatMap((number, i) =>
		number === null ? [] : [value("a", addDays(from, i), number)],
	);

function context(entries: Entry[], overrides: Partial<EvalContext> = {}) {
	const ctx: EvalContext = {
		today: TODAY,
		enteredOn: "2026-05-01",
		indicators: [
			{
				id: "a",
				name: "Indicateur A",
				kind: "scale",
				unit: null,
				cadence: "daily",
			},
			{
				id: "b",
				name: "Indicateur B",
				kind: "yes_no",
				unit: null,
				cadence: "daily",
			},
		],
		entries,
		sessions: [],
		days: [],
		stageDayIds: [],
		baseline: null,
		...overrides,
	};
	return ctx;
}

// Rolling reference ------------------------------------------------------------------------------

test("a median is the middle value, or the mean of the two middle ones", () => {
	assert.equal(median([3, 1, 2]), 2);
	assert.equal(median([4, 1, 3, 2]), 2.5);
	assert.equal(median([5]), 5);
});

test("a rolling reference reads the days before, without the days marked « oui »", () => {
	const entries = [
		...series("2026-06-01", [2, 2, 3, 9, 2, 3, 2]),
		// The 4th is marked: its 9 is left out
		value("b", "2026-06-04", 1),
		value("b", "2026-06-05", 0),
	];
	const ctx = context(entries);
	const c = criterion({ reference_stat: "median", exclude_indicator_id: "b" });
	assert.equal(referenceOf(c, ctx, "2026-06-08"), 2);
	// Without the exclusion the 9 counts in the mean
	assert.equal(
		referenceOf(
			{ ...c, exclude_indicator_id: null, reference_stat: "mean" },
			ctx,
			"2026-06-08",
		),
		23 / 7,
	);
	// The pathway's fixed period, when no days are given
	assert.equal(
		referenceOf(
			{
				...c,
				reference_days: null,
				reference_stat: null,
				exclude_indicator_id: null,
			},
			context(entries, { baseline: { from: "2026-06-01", to: "2026-06-02" } }),
			"2026-06-20",
		),
		2,
	);
	// Nothing before: no reference
	assert.equal(referenceOf(c, ctx, "2026-06-01"), null);
});

test("a mean compared to a rolling reference reads the days before its window", () => {
	const entries = series("2026-06-16", [
		...Array(8).fill(2),
		// The window: the last 7 days
		...[4, 4, 5, 4, 4, 4, 4],
	]);
	const c = criterion({
		role: "advance",
		aggregate: "average",
		comparator: "gte",
		threshold: 2,
		window_days: 7,
		count_min: null,
		min_entries: 5,
		reference_days: 7,
		reference_stat: "mean",
	});
	const result = evaluateCriterion(c, context(entries));
	assert.equal(result.status, "met");
	assert.equal(result.reference, 2);
	assert.ok(Math.abs((result.value ?? 0) - (29 / 7 - 2)) < 1e-9);
	assert.equal(
		result.rule,
		"Moyenne de « Indicateur A » sur 7 jours : écart avec la moyenne des 7 jours précédents de 2 ou plus",
	);
});

// Days in a row ----------------------------------------------------------------------------------

test("days in a row start once the condition held k days in a row, a gap breaks the run", () => {
	// Reference: the median of the 7 days before each day, 2 all along
	const before = Array(7).fill(2);
	const c = criterion({ count_min: 2 });

	// One day above, a day without a value, one day above: never 2 in a row
	let result = evaluateCriterion(
		c,
		context(series("2026-06-21", [...before, 5, null, 5])),
	);
	assert.equal(result.status, "not_met");
	assert.equal(result.text, "1 jour de suite sur 2");

	// Two days in a row at reference + 2 or more
	result = evaluateCriterion(
		c,
		context(series("2026-06-21", [...before, 5, 4])),
	);
	assert.equal(result.status, "met");
	assert.equal(result.since, "2026-06-29");
	assert.equal(result.text, "Depuis le 29 juin");
	assert.equal(
		result.rule,
		"« Indicateur A » : écart avec la médiane des 7 jours précédents de +2 ou plus 2 jours de suite, sur 28 jours",
	);
});

test("without an end condition, the state ends the first day the condition no longer holds", () => {
	const c = criterion({
		reference: "value",
		reference_days: null,
		reference_stat: null,
		threshold: 5,
		count_min: 2,
	});
	const result = evaluateCriterion(
		c,
		context(series("2026-06-26", [6, 6, 6, 3, 6])),
	);
	assert.equal(result.status, "not_met");
	assert.equal(result.text, "1 jour de suite sur 2");
	assert.equal(
		result.rule,
		"« Indicateur A » à 5 ou plus 2 jours de suite, sur 28 jours",
	);
});

test("with an end condition, the state holds until it held its days in a row", () => {
	const c = criterion({
		reference: "value",
		reference_days: null,
		reference_stat: null,
		threshold: 5,
		count_min: 2,
		end_comparator: "lte",
		end_threshold: 3,
		end_count: 2,
	});
	// Triggered on the 2nd day; a 4 is neither: still on; one day at 3 or less is not enough
	let result = evaluateCriterion(
		c,
		context(series("2026-06-26", [6, 6, 4, 3, 4])),
	);
	assert.equal(result.status, "met");
	assert.equal(result.since, "2026-06-27");
	assert.equal(result.text, "Depuis le 27 juin · fin : 0 jour sur 2");
	// Two days in a row at 3 or less end it
	result = evaluateCriterion(c, context(series("2026-06-26", [6, 6, 4, 3, 2])));
	assert.equal(result.status, "not_met");
	assert.equal(result.since, null);
	assert.equal(
		result.rule,
		"« Indicateur A » à 5 ou plus 2 jours de suite, jusqu’à 3 ou moins 2 jours de suite, sur 28 jours",
	);
	// A day without a value breaks the run of the end, never the state
	result = evaluateCriterion(
		c,
		context(series("2026-06-25", [6, 6, 3, null, 3])),
	);
	assert.equal(result.status, "met");
});

test("days in a row without enough values are insufficient data", () => {
	const c = criterion({
		reference: "value",
		reference_days: null,
		reference_stat: null,
		threshold: 5,
		min_entries: 4,
	});
	const result = evaluateCriterion(c, context(series("2026-06-29", [6, 6])));
	assert.equal(result.status, "insufficient_data");
});

test("a day without a reference breaks the run", () => {
	// Nothing before the 29th: no reference for the 29th
	const c = criterion({ count_min: 1, reference_days: 2 });
	const result = evaluateCriterion(c, context(series("2026-06-29", [9, 9])));
	// The 30th reads the 28th-29th: only the 29th, 9; 9 − 9 is not 2 or more
	assert.equal(result.status, "not_met");
});

// "A ou B" ----------------------------------------------------------------------------------------

test("a group where one is enough is met by either of its criteria", () => {
	const group: CriterionGroup = {
		id: "g",
		stage_id: "e1",
		position: 0,
		label: null,
		min_met: 1,
	};
	const a = criterion({
		id: "x",
		role: "advance",
		watch_action: null,
		group_id: "g",
		kind: "min_days",
		indicator_id: null,
		aggregate: null,
		comparator: null,
		threshold: null,
		reference: "value",
		reference_days: null,
		reference_stat: null,
		window_days: null,
		count_min: 400,
		min_entries: null,
	});
	const b = { ...a, id: "y", position: 1, count_min: 3 };
	const evaluation = evaluateStage("e1", [a, b], [group], context([]));
	assert.equal(evaluation.groups[0].status, "met");
	assert.equal(evaluation.groups[0].text, "Un au choix : rempli");
	assert.equal(evaluation.passable, true);
	assert.equal(
		orText(evaluation.groups[0].results.map((result) => result.rule)),
		"« Au moins 400 jours dans l’étape » ou « Au moins 3 jours dans l’étape »",
	);
});

// Performance within the tolerance ---------------------------------------------------------------

test("a performance within the tolerance leaves out the sessions past it", () => {
	const c = criterion({
		role: "advance",
		watch_action: null,
		kind: "performance",
		indicator_id: null,
		aggregate: null,
		comparator: null,
		threshold: null,
		reference: "value",
		reference_days: null,
		reference_stat: null,
		window_days: null,
		count_min: null,
		min_entries: null,
		movement_id: "m",
		perf_metric: "reps",
		perf_sets: 1,
		perf_reps: 10,
		perf_within_tolerance: true,
	});
	const sets = [{ reps: 12, seconds: null, weight: 0 }];
	const past = {
		movementId: "m",
		day: "2026-06-29",
		sets,
		withinTolerance: false,
	};
	let result = evaluateCriterion(c, context([], { performances: [past] }));
	assert.equal(result.status, "insufficient_data");
	assert.equal(result.text, "Aucune séance dans la tolérance pour l’instant");
	result = evaluateCriterion(
		c,
		context([], {
			performances: [
				past,
				{ ...past, day: "2026-06-30", withinTolerance: true },
			],
		}),
	);
	assert.equal(result.status, "met");
	// Without the option, every session counts
	result = evaluateCriterion(
		{ ...c, perf_within_tolerance: false },
		context([], { performances: [past] }),
	);
	assert.equal(result.status, "met");
	assert.equal(
		ruleText(c, { indicator: null, dayName: null, movementName: "Exercice B" }),
		"« Exercice B » : une série d’au moins 10 répétitions, sans dépasser la tolérance, depuis le début de l’étape",
	);
});

// Editor ------------------------------------------------------------------------------------------

test("the editor keeps the advanced columns only where they mean something", () => {
	const base = newCriterion("c", "indicator", "watch");
	const consecutive = cleanCriterion({
		...base,
		indicator_id: "a",
		aggregate: "consecutive_days",
		threshold: 2,
		reference: "baseline",
		reference_days: 14,
		reference_stat: "median",
		exclude_indicator_id: "b",
		count_min: 2,
		count_max: 5,
		end_comparator: "lte",
		end_threshold: 1,
		end_count: 2,
	});
	assert.equal(consecutive.count_max, null);
	assert.equal(consecutive.reference_days, 14);
	assert.equal(consecutive.end_count, 2);
	assert.equal(
		criterionIssue(consecutive, { weekly: false, hasBaseline: false }),
		null,
	);

	// A sum has no reference, so none of its columns
	const sum = cleanCriterion({ ...consecutive, aggregate: "sum" });
	assert.equal(sum.reference, "value");
	assert.equal(sum.reference_days, null);
	assert.equal(sum.exclude_indicator_id, null);
	assert.equal(sum.end_comparator, null);

	// An end condition is whole
	assert.equal(
		criterionIssue(
			{ ...consecutive, end_count: null },
			{ weekly: false, hasBaseline: false },
		)?.field,
		"end",
	);
	// More days in a row than the window
	assert.equal(
		criterionIssue(
			{ ...consecutive, count_min: 40 },
			{ weekly: false, hasBaseline: false },
		)?.field,
		"count_min",
	);
	// The fixed period needs the pathway's; a rolling reference does not
	assert.equal(
		criterionIssue(
			{ ...consecutive, reference_days: null },
			{ weekly: false, hasBaseline: false },
		)?.field,
		"reference",
	);
	assert.equal(
		criterionIssue(
			{ ...consecutive, reference_days: 1 },
			{ weekly: false, hasBaseline: false },
		)?.field,
		"reference_days",
	);

	// Typed as text
	const parsed = criterionFromTexts(consecutive, {
		threshold: "2",
		window_days: "28",
		min_entries: "1",
		count_min: "2",
		count_max: "",
		reference_days: "10",
		end_threshold: "0,5",
		end_count: "3",
	});
	assert.ok(!("message" in parsed));
	assert.equal(parsed.reference_days, 10);
	assert.equal(parsed.end_threshold, 0.5);

	// A rolling reference needs no period on the pathway
	assert.deepEqual(
		pathwayIssues({
			name: "Parcours A",
			note: null,
			baseline_from: null,
			baseline_to: null,
			stages: [],
			watch: [consecutive],
		}),
		[],
	);

	// A saved row reads back as the same draft
	const saved = criterionDraft({
		...consecutive,
		stage_id: null,
		position: 0,
		confirmed_on: null,
	});
	assert.deepEqual(saved, consecutive);
});
