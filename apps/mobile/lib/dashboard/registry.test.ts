import assert from "node:assert/strict";
import { test } from "node:test";

import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { CriterionResult, StageEvaluation } from "../pathway/criteria.ts";
import {
	DEFAULT_LAYOUT,
	isWatchProposal,
	layoutList,
	moveWidget,
	pinnedTrend,
	remainingCriteria,
	resolveDashboard,
	type DashboardContext,
	type DashboardPathway,
} from "./registry.ts";

const TODAY = "2026-12-14";

const pinned = {
	id: "a",
	name: "Indicateur A",
	kind: "scale",
	min_value: 0,
	max_value: 10,
	unit: null,
	choices: [],
	group_name: null,
	cadence: "daily",
	lower_is_better: true,
	position: 0,
	archived_at: null,
	pinned: true,
} satisfies Indicator;

function pathway(proposal: DashboardPathway["overview"]["proposal"] = null) {
	return { overview: { evaluation: null, proposal } };
}

function context(overrides: Partial<DashboardContext> = {}): DashboardContext {
	return {
		today: TODAY,
		pathways: [],
		pinned: [],
		statuses: [],
		regularity: {
			today: null,
			week: null,
			dayStreak: 0,
			weekStreak: 0,
			completeDays: 0,
			expectedDays: 0,
			activeDays: 0,
			watch: false,
		},
		milestones: [],
		records: [],
		...overrides,
	};
}

const full = context({
	pathways: [pathway(), pathway()],
	pinned: [pinned],
});

test("by default, every widget that has something to show, by priority", () => {
	assert.deepEqual(resolveDashboard(full), [
		"stage_progress",
		"pinned_indicators",
		"regularity",
	]);
	assert.deepEqual(resolveDashboard(context()), ["regularity"]);
});

test("the user's order and hidden widgets replace the default", () => {
	assert.deepEqual(
		resolveDashboard(full, {
			order: ["regularity", "records"],
			hidden: ["pinned_indicators"],
		}),
		// Records has nothing to show; not arranged yet comes last
		["regularity", "stage_progress"],
	);
});

test("only an alert or a step back is a watch proposal", () => {
	assert.equal(isWatchProposal({ kind: "alert", reasons: ["A"] }), true);
	assert.equal(
		isWatchProposal({ kind: "retreat", toStageId: "e1", reasons: ["A"] }),
		true,
	);
	assert.equal(
		isWatchProposal({ kind: "advance", toStageId: "e2", reasons: [] }),
		false,
	);
	assert.equal(isWatchProposal(null), false);
});

test("the list of the sheet follows the user's order, and a move swaps two neighbours", () => {
	const list = layoutList(full, DEFAULT_LAYOUT);
	assert.deepEqual(list, [
		"stage_progress",
		"milestones",
		"pinned_indicators",
		"records",
		"regularity",
	]);
	const moved = moveWidget(list, "milestones", -1);
	assert.deepEqual(moved.slice(0, 2), ["milestones", "stage_progress"]);
	assert.deepEqual(moveWidget(list, "stage_progress", -1), list);
	assert.deepEqual(
		layoutList(full, { order: ["regularity"], hidden: [] })[0],
		"regularity",
	);
});

function result(
	status: CriterionResult["status"],
	rule: string,
): CriterionResult {
	return {
		criterion: {} as CriterionResult["criterion"],
		status,
		value: null,
		target: null,
		counted: 0,
		possible: 0,
		progress: null,
		rule,
		text: "",
	};
}

test("what is left to pass a stage: the criteria not met, and the groups not met", () => {
	const evaluation: StageEvaluation = {
		advance: [
			result("met", "Critère 1"),
			result("insufficient_data", "Critère 2"),
			result("confirmed", "Critère 3"),
			result("to_confirm", "Critère 4"),
		],
		groups: [
			{
				group: {
					id: "g",
					stage_id: "e1",
					position: 0,
					label: "Groupe A",
					min_met: 2,
				},
				status: "not_met",
				met: 1,
				total: 3,
				text: "1 sur 3 rempli, 2 requis",
				results: [],
			},
		],
		watch: [],
		met: 2,
		total: 5,
		passable: false,
		pending: [],
	};
	assert.deepEqual(remainingCriteria(evaluation), [
		"Critère 2",
		"Critère 4",
		"Groupe A : 1 sur 3 rempli, 2 requis",
	]);
	assert.deepEqual(remainingCriteria(null), []);
});

test("a pinned indicator's trend: the last 7 days against the 7 before", () => {
	const entries: Entry[] = [
		{
			indicator_id: "a",
			entry_date: "2026-12-01",
			value_number: 6,
			value_text: null,
		},
		{
			indicator_id: "a",
			entry_date: "2026-12-05",
			value_number: 4,
			value_text: null,
		},
		{
			indicator_id: "a",
			entry_date: "2026-12-10",
			value_number: 3,
			value_text: null,
		},
		{
			indicator_id: "a",
			entry_date: "2026-12-14",
			value_number: 2,
			value_text: null,
		},
	];
	const trend = pinnedTrend(pinned, entries, TODAY);
	assert.equal(trend?.current, 2.5);
	assert.equal(trend?.previous, 5);
	assert.equal(
		pinnedTrend({ ...pinned, kind: "yes_no" }, entries, TODAY),
		null,
	);
});

test("milestones and records: shown once something is recent, before the regularity", () => {
	const milestone = {
		id: "t1",
		kind: "stage" as const,
		day: TODAY,
		title: "Étape 2",
		subtitle: "Parcours A",
		pathwayId: "pa",
		goalId: null,
	};
	const record = {
		movementId: "m",
		movementName: "Exercice B",
		kind: "longest_hold" as const,
		score: 45,
		text: "45 s",
		day: TODAY,
	};
	assert.deepEqual(
		resolveDashboard(context({ milestones: [milestone], records: [record] })),
		["milestones", "records", "regularity"],
	);
});
