import assert from "node:assert/strict";
import { test } from "node:test";

import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { DueItem } from "../pathway/cadence.ts";
import type { CriterionResult, StageEvaluation } from "../pathway/criteria.ts";
import type { HomePlan } from "../pathway/home.ts";
import type { ActiveDay } from "../pathway/model.ts";
import {
	DEFAULT_LAYOUT,
	editableLayout,
	layoutList,
	mergeOrder,
	moveWidget,
	pinnedTrend,
	remainingCriteria,
	resolveDashboard,
	type DashboardContext,
	type DashboardPathway,
} from "./registry.ts";

const TODAY = "2026-12-14";

function due(overrides: Partial<DueItem> & { dayId: string }): DueItem {
	return {
		name: overrides.dayId,
		programName: "Programme A",
		cadence: "per_day",
		count: 1,
		status: "due",
		doneToday: 0,
		targetToday: 1,
		doneWeek: 0,
		targetWeek: null,
		availableAt: null,
		inProgressId: null,
		...overrides,
	};
}

const nextDay: ActiveDay = {
	id: "f1",
	name: "Jour A",
	programId: "p",
	programName: "Programme F",
	cadence: "free",
	count: null,
	minGapHours: null,
	activeSince: null,
};

function plan(overrides: Partial<HomePlan> = {}): HomePlan {
	const daily = overrides.daily ?? [];
	const journal = overrides.journal ?? null;
	return {
		daily,
		weekly: [],
		journal,
		today: { done: 0, total: daily.length + (journal ? 1 : 0) },
		next: null,
		...overrides,
	};
}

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
		plan: plan(),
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

// A rehabilitation-like account: routines every day, a weekly day, a pathway, pinned indicators
const rehab = context({
	plan: plan({
		daily: [due({ dayId: "r1", name: "Routine A", count: 2 })],
		weekly: [due({ dayId: "w1", cadence: "per_week", count: 3 })],
		journal: { filled: 1, total: 3 },
	}),
	pathways: [pathway(), pathway()],
	pinned: [pinned],
});

// A strength-like account: free days in rotation only
const strength = context({ plan: plan({ next: nextDay }) });

test("rehabilitation: the routines of the day first, then three widgets at most", () => {
	assert.deepEqual(resolveDashboard(rehab), {
		alert: null,
		primary: "today_actions",
		secondary: ["stage_progress", "week_schedule", "pinned_indicators"],
	});
});

test("strength: the next session first, the regularity under it", () => {
	assert.deepEqual(resolveDashboard(strength), {
		alert: null,
		primary: "next_session",
		secondary: ["regularity"],
	});
});

test("a triggered watch rule stands on top, whatever the layout", () => {
	const ctx = context({
		...rehab,
		pathways: [
			pathway({ kind: "alert", reasons: ["Indicateur A à 7 ou plus"] }),
		],
	});
	const hiddenAll = {
		order: [],
		hidden: ["watch_alerts", "stage_progress"] as const,
	};
	const resolved = resolveDashboard(ctx, {
		order: [...hiddenAll.order],
		hidden: [...hiddenAll.hidden],
	});
	assert.equal(resolved.alert, "watch_alerts");
	assert.equal(resolved.primary, "today_actions");
	assert.equal(resolved.secondary.includes("stage_progress"), false);
	// A proposal to move on is no alert
	assert.equal(
		resolveDashboard(
			context({
				pathways: [pathway({ kind: "advance", toStageId: "e2", reasons: [] })],
			}),
		).alert,
		null,
	);
});

test("only the journal due: it is the main action", () => {
	const ctx = context({ plan: plan({ journal: { filled: 0, total: 2 } }) });
	assert.equal(resolveDashboard(ctx).primary, "today_actions");
	assert.equal(resolveDashboard(context()).primary, null);
});

test("the user's order and hidden widgets replace the default, without the limit of three", () => {
	const layout = {
		order: ["regularity", "pinned_indicators"] as const,
		hidden: ["week_schedule"] as const,
	};
	const resolved = resolveDashboard(rehab, {
		order: [...layout.order],
		hidden: [...layout.hidden],
	});
	assert.deepEqual(resolved.secondary, [
		"regularity",
		"pinned_indicators",
		// Not arranged yet: after the others, in the default order
		"stage_progress",
	]);
	// The main action is never among the others, even when the layout names it
	const named = resolveDashboard(rehab, {
		order: ["today_actions", "regularity"],
		hidden: [],
	});
	assert.equal(named.secondary.includes("today_actions"), false);
});

test("the list of the sheet follows the user's order, and a move swaps two neighbours", () => {
	const list = layoutList(rehab, DEFAULT_LAYOUT);
	assert.deepEqual(list, [
		"stage_progress",
		"week_schedule",
		"next_session",
		"milestones",
		"pinned_indicators",
		"records",
		"regularity",
	]);
	const moved = moveWidget(list, "milestones", -1);
	assert.deepEqual(moved.slice(2, 4), ["milestones", "next_session"]);
	assert.deepEqual(moveWidget(list, "stage_progress", -1), list);
	assert.deepEqual(
		layoutList(rehab, { order: ["regularity"], hidden: [] })[0],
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

test("the sheet starts from what the screen shows: the widgets past the first three hidden", () => {
	const layout = editableLayout(rehab, DEFAULT_LAYOUT);
	assert.deepEqual(layout.hidden, ["regularity"]);
	// next_session has nothing to show: not hidden, it appears once it has
	assert.deepEqual(resolveDashboard(rehab, layout), resolveDashboard(rehab));
	const own = { order: ["regularity" as const], hidden: [] };
	assert.equal(editableLayout(rehab, own), own);
});

test("the main action of the moment keeps its saved place when the others move", () => {
	assert.deepEqual(
		mergeOrder(
			["regularity", "next_session", "week_schedule"],
			["week_schedule", "regularity", "pinned_indicators"],
		),
		["week_schedule", "next_session", "regularity", "pinned_indicators"],
	);
	assert.deepEqual(mergeOrder(null, ["regularity"]), ["regularity"]);
});

test("milestones and records: shown once something is recent, before the regularity", () => {
	assert.equal(
		resolveDashboard(strength).secondary.includes("milestones"),
		false,
	);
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
		resolveDashboard(
			context({ ...strength, milestones: [milestone], records: [record] }),
		).secondary,
		["milestones", "records", "regularity"],
	);
});
