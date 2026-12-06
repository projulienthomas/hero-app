import assert from "node:assert/strict";
import { test } from "node:test";

import { validateDraft, emptyDraft } from "../journal/indicators.ts";
import {
	criterionIssue,
	criterionProblem,
	newCriterion,
	stageIssue,
	stageProblem,
	type PathwayDocument,
	type StageDraft,
} from "./document.ts";
import {
	criterionFromTexts,
	expectedDaysOf,
	pathwayIssues,
} from "./editor-checks.ts";

const texts = {
	threshold: "",
	window_days: "",
	min_entries: "",
	count_min: "",
	count_max: "",
};

const stage = (id: string, name: string): StageDraft => ({
	id,
	name,
	expected_days: null,
	note: null,
	program_day_ids: [],
	groups: [],
	criteria: [],
});

const doc = (changes: Partial<PathwayDocument> = {}): PathwayDocument => ({
	name: "Parcours A",
	note: null,
	baseline_from: null,
	baseline_to: null,
	stages: [stage("s1", "Étape 1"), stage("s2", "Étape 2")],
	watch: [],
	...changes,
});

test("the criterion's numbers are read from the texts, the first bad one is named", () => {
	const draft = newCriterion("c1", "indicator", "advance");
	const read = criterionFromTexts(draft, {
		...texts,
		threshold: "7,5",
		window_days: "14",
		min_entries: "5",
	});
	assert.ok(!("message" in read));
	assert.equal(read.threshold, 7.5);
	assert.equal(read.window_days, 14);
	const bad = criterionFromTexts(draft, {
		...texts,
		window_days: "deux",
		count_max: "x",
	});
	assert.ok("message" in bad);
	assert.equal(bad.field, "window_days");
});

test("each criterion problem names its field, with the same sentence as before", () => {
	const options = { weekly: false, hasBaseline: false };
	const base = {
		...newCriterion("c1", "indicator", "advance"),
		indicator_id: "i1",
		threshold: 3,
	};
	const cases: [Parameters<typeof criterionIssue>[0], string][] = [
		[{ ...base, indicator_id: null }, "indicator_id"],
		[{ ...base, threshold: null }, "threshold"],
		[{ ...base, window_days: 0 }, "window_days"],
		[{ ...base, min_entries: 30 }, "min_entries"],
		[{ ...base, reference: "baseline", aggregate: "sum" }, "aggregate"],
		[{ ...base, reference: "baseline" }, "reference"],
		[{ ...base, aggregate: "matching_days" }, "count_min"],
		[{ ...base, aggregate: "matching_days", count_max: 9 }, "count_max"],
		[{ ...newCriterion("c2", "manual", "advance") }, "label"],
		[{ ...newCriterion("c3", "min_days", "watch") }, "kind"],
		[
			{ ...newCriterion("c4", "min_days", "advance"), count_min: 0 },
			"count_min",
		],
		[
			{
				...newCriterion("c5", "sessions", "advance"),
				session_measure: "adherence",
				window_days: 14,
			},
			"threshold",
		],
	];
	for (const [criterion, field] of cases) {
		const issue = criterionIssue(criterion, options);
		assert.equal(issue?.field, field, JSON.stringify(criterion));
		assert.equal(criterionProblem(criterion, options), issue?.message);
	}
	assert.equal(criterionIssue(base, options), null);
	assert.equal(
		criterionIssue({ ...base, window_days: 10 }, { ...options, weekly: true })
			?.field,
		"window_days",
	);
});

test("a stage's problem names its name or its group", () => {
	assert.equal(stageIssue(stage("s1", " "))?.field, "name");
	const grouped: StageDraft = {
		...stage("s1", "Étape 1"),
		groups: [{ id: "g1", label: "Groupe A", min_met: 2 }],
	};
	assert.equal(stageIssue(grouped)?.field, "group:g1");
	assert.equal(stageProblem(grouped), stageIssue(grouped)?.message);
	assert.equal(stageIssue(stage("s1", "Étape 1")), null);
});

test("the indicative length is a whole number of days from 1 to 730", () => {
	assert.deepEqual(expectedDaysOf(""), { ok: true, days: null });
	assert.deepEqual(expectedDaysOf("30"), { ok: true, days: 30 });
	for (const text of ["0", "731", "1,5", "trente"]) {
		assert.equal(expectedDaysOf(text).ok, false, text);
	}
});

test("a pathway's problems point at its name, a stage or the baseline", () => {
	assert.deepEqual(pathwayIssues(doc()), []);
	assert.deepEqual(
		pathwayIssues(doc({ name: "  " })).map((i) => i.field),
		["name"],
	);
	const twice = doc({
		stages: [stage("s1", "Étape 1"), stage("s2", " étape 1 "), stage("s3", "")],
	});
	assert.deepEqual(
		pathwayIssues(twice).map((i) => i.field),
		["stage:s2", "stage:s3"],
	);
	assert.equal(
		pathwayIssues(twice)[0].message,
		"Deux étapes portent le même nom.",
	);
	const comparing = {
		...newCriterion("w1", "indicator", "watch"),
		reference: "baseline" as const,
	};
	assert.deepEqual(
		pathwayIssues(doc({ watch: [comparing] })).map((i) => i.field),
		["baseline"],
	);
	assert.deepEqual(
		pathwayIssues(
			doc({
				watch: [comparing],
				baseline_from: "2026-01-01",
				baseline_to: "2026-01-14",
			}),
		),
		[],
	);
});

test("an indicator's problem names the field of its form", () => {
	const draft = { ...emptyDraft("scale"), name: "Indicateur A" };
	const field = (changes: Partial<typeof draft>) => {
		const result = validateDraft({ ...draft, ...changes });
		return result.ok ? null : result.field;
	};
	assert.equal(field({}), null);
	assert.equal(field({ name: " " }), "name");
	assert.equal(field({ max: "" }), "bounds");
	assert.equal(field({ groupName: "x".repeat(200) }), "groupName");
	assert.equal(field({ kind: "number", unit: "x".repeat(200) }), "unit");
	assert.equal(field({ kind: "choice", choices: ["A", "a"] }), "choices");
});
