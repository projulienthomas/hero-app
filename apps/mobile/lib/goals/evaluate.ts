// Where each goal of a plan stands (ADR-0011): its progress from 0 to 1 and its state, with one
// sentence. An indicator or sessions target is a pathway criterion evaluated by the same engine
// (lib/pathway/criteria.ts) on a window ending today; a stage target reads where its pathway stands.
// A goal is reached only once the user says so (achieved_at): the app shows that a rule holds, it
// never marks a goal reached on its own, and a manual goal has nothing to evaluate. Pure, unit-tested
// with `npm test`.
import type { Indicator } from "../journal/indicators.ts";
import { addDays, dayKeyOf } from "../journal/dates.ts";
import type { Entry } from "../journal/values.ts";
import { evaluateCriterion, type EvalContext } from "../pathway/criteria.ts";
import { shortDay } from "../pathway/explain.ts";
import type {
	ActiveDay,
	Criterion,
	CriterionAggregate,
	CriterionComparator,
	DayKey,
	SessionFact,
	SessionMeasure,
	Stage,
	Transition,
} from "../pathway/model.ts";
import { pathwayState } from "../pathway/position.ts";
import {
	HORIZON_LABELS,
	HORIZONS,
	parseTarget,
	type GoalHorizon,
	type GoalTargetKind,
	type StageTarget,
} from "./target.ts";

/** The columns of a goal this module reads (a goals row fits) */
export type GoalInput = {
	id: string;
	horizon: GoalHorizon;
	title: string;
	target_kind: GoalTargetKind;
	target_config: unknown;
	target_date: DayKey | null;
	achieved_at: string | null;
	position: number;
	created_at: string;
};

export type GoalStatus =
	/** The user said it is reached */
	| "achieved"
	/** Its rule holds today; only the user marks it reached */
	| "met"
	| "in_progress"
	/** Too few values to say */
	| "insufficient_data"
	/** A manual goal: only the user can say */
	| "to_confirm"
	/** Nothing to evaluate: a performance target (reserved), or a target whose rows are gone */
	| "not_followed";

export type GoalProgress<G extends GoalInput = GoalInput> = {
	goal: G;
	status: GoalStatus;
	/** 0 to 1, for a bar; null when a bar would not mean anything */
	progress: number | null;
	/** Where it stands: "12 jours sur 14 à 3 ou moins", "Étape 2 sur 4" */
	text: string;
};

export type GoalContext = {
	today: DayKey;
	indicators: Pick<Indicator, "id" | "name" | "kind" | "unit" | "cadence">[];
	entries: Entry[];
	sessions: SessionFact[];
	/** Every program day, for adherence and names */
	days: ActiveDay[];
	/** The program days of the plan: a sessions target without a day counts these */
	planDayIds: string[];
	pathways: {
		id: string;
		name: string;
		stages: Stage[];
		transitions: Transition[];
	}[];
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** The keys of an indicator or a sessions target */
type RuleConfig = {
	indicator_id?: string;
	aggregate?: CriterionAggregate;
	comparator?: CriterionComparator;
	threshold?: number | null;
	window_days?: number | null;
	min_entries?: number;
	count_min?: number | null;
	program_day_id?: string | null;
	session_measure?: SessionMeasure;
};

// A target read as a pathway criterion: the same keys, the same engine
function criterionOf(
	id: string,
	kind: "indicator" | "sessions",
	config: RuleConfig,
): Criterion {
	return {
		id,
		stage_id: null,
		group_id: null,
		role: "advance",
		kind,
		position: 0,
		label: null,
		indicator_id: config.indicator_id ?? null,
		aggregate: config.aggregate ?? null,
		comparator: config.comparator ?? null,
		threshold: config.threshold ?? null,
		reference: "value",
		window_days: config.window_days ?? null,
		count_min: config.count_min ?? null,
		count_max: null,
		min_entries: config.min_entries ?? null,
		program_day_id: config.program_day_id ?? null,
		session_measure: config.session_measure ?? null,
		watch_action: null,
		confirmed_on: null,
	};
}

function evaluateRule(
	goal: GoalInput,
	kind: "indicator" | "sessions",
	config: RuleConfig,
	ctx: GoalContext,
): Omit<GoalProgress, "goal"> {
	// The window ends today; without one, it starts the day the goal was written
	const created = dayKeyOf(new Date(goal.created_at));
	const enteredOn = config.window_days
		? addDays(ctx.today, -(config.window_days - 1))
		: created < ctx.today
			? created
			: ctx.today;
	// A plan without program days has no sessions of its own: the engine would count every session
	if (kind === "sessions" && !config.program_day_id && ctx.planDayIds.length === 0) {
		return {
			status: "insufficient_data",
			progress: null,
			text: "Aucun jour de programme dans ce plan",
		};
	}
	const evalContext: EvalContext = {
		today: ctx.today,
		enteredOn,
		indicators: ctx.indicators,
		entries: ctx.entries,
		sessions: ctx.sessions,
		days: ctx.days,
		stageDayIds: ctx.planDayIds,
		baseline: null,
	};
	const result = evaluateCriterion(
		criterionOf(goal.id, kind, config),
		evalContext,
	);
	const status: GoalStatus =
		result.status === "met"
			? "met"
			: result.status === "insufficient_data"
				? "insufficient_data"
				: "in_progress";
	return {
		status,
		progress: status === "met" ? 1 : result.progress,
		text: result.text,
	};
}

function evaluateStageTarget(
	config: StageTarget,
	ctx: GoalContext,
): Omit<GoalProgress, "goal"> {
	const pathway = ctx.pathways.find((item) => item.id === config.pathway_id);
	const stages = [...(pathway?.stages ?? [])].sort(
		(a, b) => a.position - b.position,
	);
	const target = stages.findIndex((stage) => stage.id === config.stage_id);
	if (!pathway || target === -1) {
		return {
			status: "not_followed",
			progress: null,
			text: "Étape introuvable",
		};
	}
	const state = pathwayState(
		pathway.id,
		stages,
		pathway.transitions,
		ctx.today,
	);
	if (state.status === "finished") {
		return { status: "met", progress: 1, text: "Parcours terminé" };
	}
	const current = stages.findIndex((stage) => stage.id === state.stageId);
	if (state.status === "not_started" || current === -1) {
		return {
			status: "in_progress",
			progress: 0,
			text: "Parcours pas commencé",
		};
	}
	const where = `Étape ${current + 1} sur ${stages.length} · ${stages[current].name}`;
	if (current >= target) return { status: "met", progress: 1, text: where };
	return {
		status: "in_progress",
		progress: clamp(current / target),
		text: where,
	};
}

/** Where a goal stands today */
export function evaluateGoal<G extends GoalInput>(
	goal: G,
	ctx: GoalContext,
): GoalProgress<G> {
	if (goal.achieved_at) {
		return {
			goal,
			status: "achieved",
			progress: 1,
			text: `Atteint le ${shortDay(dayKeyOf(new Date(goal.achieved_at)))}`,
		};
	}
	const target = parseTarget(goal.target_kind, goal.target_config);
	if (!target) {
		return {
			goal,
			status: "not_followed",
			progress: null,
			text: "Cible incomplète",
		};
	}
	switch (target.kind) {
		case "manual":
			return {
				goal,
				status: "to_confirm",
				progress: null,
				text: "À confirmer",
			};
		case "performance":
			return {
				goal,
				status: "not_followed",
				progress: null,
				text: "Pas encore suivi par l’app",
			};
		case "indicator":
		case "sessions":
			return {
				goal,
				...evaluateRule(goal, target.kind, target.config, ctx),
			};
		case "stage":
			return { goal, ...evaluateStageTarget(target.config, ctx) };
	}
}

export type HorizonSummary<G extends GoalInput = GoalInput> = {
	horizon: GoalHorizon;
	label: string;
	/** In their order */
	goals: GoalProgress<G>[];
	achieved: number;
	/** "1 sur 3 atteint", "Aucun objectif" */
	text: string;
};

const byPosition = (a: GoalInput, b: GoalInput) =>
	a.position - b.position || a.created_at.localeCompare(b.created_at);

/** The goals of a plan in three groups, short, medium then long term: the macro view */
export function goalsByHorizon<G extends GoalInput>(
	goals: G[],
	ctx: GoalContext,
): HorizonSummary<G>[] {
	return HORIZONS.map((horizon) => {
		const results = goals
			.filter((goal) => goal.horizon === horizon)
			.sort(byPosition)
			.map((goal) => evaluateGoal(goal, ctx));
		const achieved = results.filter(
			(result) => result.status === "achieved",
		).length;
		return {
			horizon,
			label: HORIZON_LABELS[horizon],
			goals: results,
			achieved,
			text:
				results.length === 0
					? "Aucun objectif"
					: formatAchieved(achieved, results.length),
		};
	});
}

function formatAchieved(achieved: number, total: number) {
	return `${achieved} sur ${total} ${achieved < 2 ? "atteint" : "atteints"}`;
}
