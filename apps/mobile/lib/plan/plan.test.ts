import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays, dayRange } from "../journal/dates.ts";
import {
	evaluateGoal,
	goalsByHorizon,
	type GoalContext,
	type GoalInput,
} from "../goals/evaluate.ts";
import {
	draftFromGoal,
	emptyGoalDraft,
	validateGoalDraft,
} from "../goals/draft.ts";
import { configOf, parseTarget } from "../goals/target.ts";
import type { ActiveDay, SessionFact } from "../pathway/model.ts";
import {
	activePlanOf,
	belongsTo,
	DEFAULT_PLAN_NAME,
	planNameIssue,
	resolvePlan,
	type PlanInput,
} from "./resolve.ts";

const TODAY = "2026-12-14";

const plan = (id: string, extra: Partial<PlanInput> = {}): PlanInput => ({
	id,
	name: `Plan ${id}`,
	note: null,
	position: 0,
	archived_at: null,
	created_at: "2026-01-01T12:00:00Z",
	dashboard_config: {},
	...extra,
});

const item = (id: string, plan_id: string | null, archived = false) => ({
	id,
	plan_id,
	archived_at: archived ? "2026-02-01T12:00:00Z" : null,
});

const goal = (
	id: string,
	extra: Partial<GoalInput & { plan_id: string }> = {},
) => ({
	id,
	plan_id: "a",
	horizon: "short" as const,
	title: `Objectif ${id}`,
	target_kind: "manual" as const,
	target_config: {},
	target_date: null,
	achieved_at: null,
	position: 0,
	created_at: "2026-01-01T12:00:00Z",
	...extra,
});

// Resolve ------------------------------------------------------------------------------------------

test("the active plan is the profile's, else the first one not archived", () => {
	const plans = [
		plan("b", { position: 1 }),
		plan("a", { position: 0 }),
		plan("c", { archived_at: "2026-03-01T12:00:00Z" }),
	];
	assert.equal(activePlanOf(plans, "b")?.id, "b");
	assert.equal(activePlanOf(plans, null)?.id, "a");
	// An archived plan is never active, whatever the profile says
	assert.equal(activePlanOf(plans, "c")?.id, "a");
	assert.equal(activePlanOf([], "a"), null);
});

test("a plan shows its own items and those of no plan, never another plan's or archived ones", () => {
	assert.equal(belongsTo(item("1", "a"), "a"), true);
	assert.equal(belongsTo(item("1", null), "a"), true);
	assert.equal(belongsTo({ id: "1", archived_at: null }, "a"), true);
	assert.equal(belongsTo(item("1", "b"), "a"), false);
	assert.equal(belongsTo(item("1", "a", true), "a"), false);
});

test("resolvePlan assembles programs, the main pathway and tracks, indicators and goals", () => {
	const view = resolvePlan({
		plans: [plan("a"), plan("b", { position: 1 })],
		activePlanId: "a",
		programs: [item("p1", "a"), item("p2", "b"), item("p3", null)],
		pathways: [item("w1", "b"), item("w2", "a"), item("w3", null)],
		indicators: [item("i1", null), item("i2", "a", true), item("i3", "a")],
		goals: [
			goal("g2", { position: 1 }),
			goal("g1", { position: 0 }),
			goal("g3", { plan_id: "b" }),
		],
	});
	assert.equal(view.id, "a");
	assert.equal(view.synthetic, false);
	assert.deepEqual(
		view.programs.map((p) => p.id),
		["p1", "p3"],
	);
	assert.equal(view.mainPathway?.id, "w2");
	assert.deepEqual(
		view.tracks.map((p) => p.id),
		["w3"],
	);
	assert.deepEqual(
		view.indicators.map((i) => i.id),
		["i1", "i3"],
	);
	assert.deepEqual(
		view.goals.map((g) => g.id),
		["g1", "g2"],
	);
});

test("a user without a plan gets one made up, holding everything not archived", () => {
	const view = resolvePlan({
		plans: [],
		activePlanId: null,
		programs: [item("p1", null), item("p2", null, true)],
		pathways: [item("w1", null), item("w2", null)],
		indicators: [item("i1", null)],
		goals: [],
	});
	assert.equal(view.id, null);
	assert.equal(view.synthetic, true);
	assert.equal(view.name, DEFAULT_PLAN_NAME);
	assert.deepEqual(view.dashboardConfig, {});
	assert.deepEqual(
		view.programs.map((p) => p.id),
		["p1"],
	);
	assert.equal(view.mainPathway?.id, "w1");
	assert.deepEqual(
		view.tracks.map((p) => p.id),
		["w2"],
	);
	assert.equal(view.indicators.length, 1);
});

test("a dashboard config that is not an object reads as empty", () => {
	const view = resolvePlan({
		plans: [plan("a", { dashboard_config: ["x"] })],
		activePlanId: "a",
		programs: [],
		pathways: [],
		indicators: [],
		goals: [],
	});
	assert.deepEqual(view.dashboardConfig, {});
});

test("planNameIssue checks the length and that the name is unique", () => {
	const plans = [plan("a", { name: "Plan A" })];
	assert.equal(planNameIssue("  ", plans, null), "Donne un nom au plan.");
	assert.equal(
		planNameIssue(" plan a ", plans, null),
		"Un autre plan porte déjà ce nom.",
	);
	assert.equal(planNameIssue("Plan A", plans, "a"), null);
	assert.equal(planNameIssue("x".repeat(61), plans, null) !== null, true);
});

// Targets ------------------------------------------------------------------------------------------

test("parseTarget reads each kind and refuses an incomplete config", () => {
	assert.deepEqual(parseTarget("manual", {}), { kind: "manual" });
	assert.deepEqual(parseTarget("performance", { anything: 1 }), {
		kind: "performance",
	});
	assert.equal(parseTarget("indicator", { indicator_id: "i" }), null);
	assert.equal(parseTarget("stage", { pathway_id: "w" }), null);
	const sessions = parseTarget("sessions", {
		session_measure: "sessions",
		count_min: 12,
		window_days: 28,
	});
	assert.equal(sessions?.kind, "sessions");
	assert.deepEqual(configOf(sessions!), {
		session_measure: "sessions",
		count_min: 12,
		window_days: 28,
	});
	assert.deepEqual(configOf({ kind: "manual" }), {});
});

// Evaluation ---------------------------------------------------------------------------------------

const day = (id: string, name: string): ActiveDay => ({
	id,
	name,
	programId: "p1",
	programName: "Programme A",
	cadence: "per_week",
	count: 3,
	minGapHours: null,
	activeSince: null,
});

const session = (
	id: string,
	dayKey: string,
	programDayId = "d1",
): SessionFact => ({
	id,
	programDayId,
	day: dayKey,
	at: 0,
	done: true,
});

const ctx = (extra: Partial<GoalContext> = {}): GoalContext => ({
	today: TODAY,
	indicators: [
		{
			id: "i1",
			name: "Indicateur A",
			kind: "scale",
			unit: null,
			cadence: "daily",
		},
	],
	entries: [],
	sessions: [],
	days: [day("d1", "Jour A"), day("d2", "Jour B")],
	planDayIds: ["d1"],
	pathways: [
		{
			id: "w1",
			name: "Parcours A",
			stages: [
				{ id: "s1", position: 0, name: "Étape 1", expected_days: null },
				{ id: "s2", position: 1, name: "Étape 2", expected_days: null },
				{ id: "s3", position: 2, name: "Étape 3", expected_days: null },
			],
			transitions: [
				{
					id: "t1",
					from_stage_id: null,
					to_stage_id: "s1",
					to_stage_name: "Étape 1",
					kind: "start",
					effective_on: "2026-11-01",
					created_at: "2026-11-01T12:00:00Z",
				},
				{
					id: "t2",
					from_stage_id: "s1",
					to_stage_id: "s2",
					to_stage_name: "Étape 2",
					kind: "advance",
					effective_on: "2026-12-01",
					created_at: "2026-12-01T12:00:00Z",
				},
			],
		},
	],
	...extra,
});

test("a manual goal waits for the user, and is reached only once they say so", () => {
	assert.equal(evaluateGoal(goal("g"), ctx()).status, "to_confirm");
	const done = evaluateGoal(
		goal("g", { achieved_at: "2026-12-10T12:00:00Z" }),
		ctx(),
	);
	assert.equal(done.status, "achieved");
	assert.equal(done.progress, 1);
	assert.match(done.text, /^Atteint le /);
});

test("an indicator goal reads the journal as a pathway criterion, never marks itself reached", () => {
	const target = {
		target_kind: "indicator" as const,
		target_config: {
			indicator_id: "i1",
			aggregate: "average",
			comparator: "lte",
			threshold: 3,
			window_days: 7,
			min_entries: 5,
		},
	};
	const days = dayRange(addDays(TODAY, -6), TODAY);
	const entries = (value: number) =>
		days.map((entry_date) => ({
			indicator_id: "i1",
			entry_date,
			value_number: value,
			value_text: null,
		}));
	const met = evaluateGoal(goal("g", target), ctx({ entries: entries(2) }));
	assert.equal(met.status, "met");
	assert.equal(met.progress, 1);
	const notMet = evaluateGoal(goal("g", target), ctx({ entries: entries(6) }));
	assert.equal(notMet.status, "in_progress");
	assert.equal(notMet.progress, 0.5);
	const few = evaluateGoal(
		goal("g", target),
		ctx({ entries: entries(2).slice(0, 2) }),
	);
	assert.equal(few.status, "insufficient_data");
	assert.equal(few.progress, 0.4);
});

test("a sessions goal counts the plan's days unless it names one", () => {
	const target = {
		target_kind: "sessions" as const,
		target_config: {
			session_measure: "sessions",
			count_min: 4,
			window_days: 14,
		},
	};
	const sessions = [
		session("a", addDays(TODAY, -1)),
		session("b", addDays(TODAY, -3)),
		session("c", addDays(TODAY, -5), "d2"),
		// Out of the window
		session("d", addDays(TODAY, -20)),
	];
	const result = evaluateGoal(goal("g", target), ctx({ sessions }));
	assert.equal(result.status, "in_progress");
	assert.equal(result.progress, 0.5);
	const named = evaluateGoal(
		goal("g", {
			...target,
			target_config: {
				...target.target_config,
				count_min: 1,
				program_day_id: "d2",
			},
		}),
		ctx({ sessions }),
	);
	assert.equal(named.status, "met");
	// A plan without a program day counts no session, not every session
	const empty = evaluateGoal(goal("g", target), ctx({ sessions, planDayIds: [] }));
	assert.equal(empty.status, "insufficient_data");
	assert.equal(empty.text, "Aucun jour de programme dans ce plan");
});

test("a stage goal follows its pathway's transitions", () => {
	const toStage = (stage_id: string) => ({
		target_kind: "stage" as const,
		target_config: { pathway_id: "w1", stage_id },
	});
	const reached = evaluateGoal(goal("g", toStage("s2")), ctx());
	assert.equal(reached.status, "met");
	assert.equal(reached.text, "Étape 2 sur 3 · Étape 2");
	const ahead = evaluateGoal(goal("g", toStage("s3")), ctx());
	assert.equal(ahead.status, "in_progress");
	assert.equal(ahead.progress, 0.5);
	const missing = evaluateGoal(goal("g", toStage("gone")), ctx());
	assert.equal(missing.status, "not_followed");
	const notStarted = evaluateGoal(
		goal("g", toStage("s3")),
		ctx({ today: "2026-10-01" }),
	);
	assert.equal(notStarted.progress, 0);
});

test("a performance goal is reserved, and an incomplete target is reported", () => {
	assert.equal(
		evaluateGoal(goal("g", { target_kind: "performance" }), ctx()).status,
		"not_followed",
	);
	const broken = evaluateGoal(
		goal("g", { target_kind: "indicator", target_config: {} }),
		ctx(),
	);
	assert.equal(broken.status, "not_followed");
	assert.equal(broken.text, "Cible incomplète");
});

test("goalsByHorizon gives three groups in order, with what is reached", () => {
	const groups = goalsByHorizon(
		[
			goal("l", { horizon: "long" }),
			goal("s2", { position: 1, achieved_at: "2026-12-01T12:00:00Z" }),
			goal("s1", { position: 0 }),
		],
		ctx(),
	);
	assert.deepEqual(
		groups.map((group) => group.label),
		["Court terme", "Moyen terme", "Long terme"],
	);
	assert.deepEqual(
		groups[0].goals.map((result) => result.goal.id),
		["s1", "s2"],
	);
	assert.equal(groups[0].text, "1 sur 2 atteint");
	assert.equal(groups[1].text, "Aucun objectif");
	assert.equal(groups[2].text, "0 sur 1 atteint");
});

// The goal form ------------------------------------------------------------------------------------

test("validateGoalDraft checks the title and turns each kind into its target", () => {
	assert.deepEqual(validateGoalDraft(emptyGoalDraft()), {
		ok: false,
		field: "title",
		message: "Donne un titre à l’objectif.",
	});
	const manual = validateGoalDraft({
		...emptyGoalDraft("long"),
		title: "  Objectif A ",
		note: " ",
	});
	assert.deepEqual(manual, {
		ok: true,
		values: {
			horizon: "long",
			title: "Objectif A",
			note: null,
			target_date: null,
			target_kind: "manual",
			target_config: {},
		},
	});
	const indicator = {
		...emptyGoalDraft(),
		title: "A",
		kind: "indicator" as const,
	};
	assert.equal(
		(validateGoalDraft(indicator) as { field: string }).field,
		"indicator",
	);
	const matching = validateGoalDraft({
		...indicator,
		indicatorId: "i1",
		aggregate: "matching_days",
		threshold: "2,5",
		windowDays: "14",
		countMin: "12",
	});
	assert.equal(matching.ok, true);
	assert.deepEqual(matching.ok && matching.values.target_config, {
		indicator_id: "i1",
		aggregate: "matching_days",
		comparator: "lte",
		threshold: 2.5,
		window_days: 14,
		min_entries: 12,
		count_min: 12,
	});
	assert.equal(
		(
			validateGoalDraft({
				...indicator,
				indicatorId: "i1",
				threshold: "3",
				windowDays: "0",
			}) as {
				field: string;
			}
		).field,
		"windowDays",
	);
	const adherence = validateGoalDraft({
		...emptyGoalDraft(),
		title: "A",
		kind: "sessions",
		sessionMeasure: "adherence",
		countMin: "75,5",
	});
	assert.equal(
		(
			validateGoalDraft({
				...emptyGoalDraft(),
				title: "A",
				kind: "sessions",
				sessionMeasure: "adherence",
				countMin: "0,5",
			}) as { field: string }
		).field,
		"countMin",
	);
	assert.deepEqual(adherence.ok && adherence.values.target_config, {
		session_measure: "adherence",
		threshold: 75.5,
		window_days: null,
		program_day_id: null,
	});
	assert.equal(
		(
			validateGoalDraft({
				...emptyGoalDraft(),
				title: "A",
				kind: "stage",
				pathwayId: "w1",
			}) as {
				field: string;
			}
		).field,
		"stage",
	);
});

test("a saved goal reads back into the same form", () => {
	const draft = {
		...emptyGoalDraft("medium"),
		title: "Objectif B",
		kind: "sessions" as const,
		sessionMeasure: "adherence" as const,
		countMin: "80",
		windowDays: "28",
		programDayId: "d1",
	};
	const checked = validateGoalDraft(draft);
	assert.equal(checked.ok, true);
	if (!checked.ok) return;
	assert.deepEqual(draftFromGoal(checked.values), draft);
	const stage = {
		...emptyGoalDraft(),
		title: "C",
		kind: "stage" as const,
		pathwayId: "w",
		stageId: "s",
	};
	const saved = validateGoalDraft(stage);
	assert.equal(saved.ok && draftFromGoal(saved.values).stageId, "s");
});
