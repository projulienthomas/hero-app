// Plans and their goals as the complete export writes them (ADR-0011), with the keys the import reads
// (docs/IMPORT.md): names instead of ids, a goal's target with the names of what it reads, and only
// the keys that hold something. Pure, unit-tested with `npm test`.
import {
	HORIZONS,
	parseTarget,
	type GoalHorizon,
	type GoalTargetKind,
} from "../goals/target.ts";
import type { DayRef } from "../pathway/import.ts";

export type PlanForExport = {
	id: string;
	name: string;
	note: string | null;
	position: number;
	archived_at: string | null;
	created_at: string;
};

export type GoalForExport = {
	plan_id: string;
	horizon: GoalHorizon;
	title: string;
	note: string | null;
	target_date: string | null;
	target_kind: GoalTargetKind;
	target_config: unknown;
	achieved_at: string | null;
	position: number;
	created_at: string;
};

export type PlanExportNames = {
	indicators: Map<string, string>;
	days: Map<string, DayRef>;
	pathways: {
		id: string;
		name: string;
		stages: { id: string; name: string }[];
	}[];
};

// Drops the keys that hold nothing
function compact<T extends Record<string, unknown>>(row: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(row).filter(
			([, value]) =>
				value !== null &&
				value !== undefined &&
				!(Array.isArray(value) && value.length === 0),
		),
	) as Partial<T>;
}

const byPosition = (
	a: { position: number; created_at: string },
	b: { position: number; created_at: string },
) => a.position - b.position || a.created_at.localeCompare(b.created_at);

// A goal's target with names; null for a manual goal (a missing target is manual)
function exportTarget(goal: GoalForExport, names: PlanExportNames) {
	if (goal.target_kind === "performance") {
		return {
			kind: "performance",
			...(typeof goal.target_config === "object" && goal.target_config
				? goal.target_config
				: {}),
		};
	}
	const target = parseTarget(goal.target_kind, goal.target_config);
	if (!target) return null;
	switch (target.kind) {
		case "manual":
		case "performance":
			return null;
		case "indicator": {
			const c = target.config;
			const indicator = names.indicators.get(c.indicator_id);
			// An indicator deleted since: the goal is kept, without its target
			if (!indicator) return null;
			return compact({
				kind: "indicator",
				indicator,
				aggregate: c.aggregate,
				comparator: c.comparator,
				threshold: c.threshold,
				window_days: c.window_days,
				min_entries: c.min_entries,
				count_min: c.count_min,
			});
		}
		case "sessions": {
			const c = target.config;
			const day = c.program_day_id ? names.days.get(c.program_day_id) : null;
			// A program day deleted since: left out rather than widened to every day
			if (day === undefined) return null;
			return compact({
				kind: "sessions",
				measure: c.session_measure,
				day,
				count_min: c.count_min,
				threshold: c.threshold,
				window_days: c.window_days,
			});
		}
		case "stage": {
			const pathway = names.pathways.find(
				(row) => row.id === target.config.pathway_id,
			);
			const stage = pathway?.stages.find(
				(row) => row.id === target.config.stage_id,
			);
			// A stage deleted since: the goal is kept, without its target
			if (!pathway || !stage) return null;
			return { kind: "stage", pathway: pathway.name, stage: stage.name };
		}
	}
}

/** The user's plans in their order, each with its goals, short term first */
export function exportPlans(
	plans: PlanForExport[],
	goals: GoalForExport[],
	activePlanId: string | null,
	names: PlanExportNames,
) {
	return [...plans].sort(byPosition).map((plan) =>
		compact({
			name: plan.name,
			note: plan.note,
			active: plan.id === activePlanId ? true : null,
			archived: plan.archived_at !== null ? true : null,
			goals: goals
				.filter((goal) => goal.plan_id === plan.id)
				.sort(
					(a, b) =>
						HORIZONS.indexOf(a.horizon) - HORIZONS.indexOf(b.horizon) ||
						byPosition(a, b),
				)
				.map((goal) =>
					compact({
						title: goal.title,
						horizon: goal.horizon,
						note: goal.note,
						target_date: goal.target_date,
						achieved_at: goal.achieved_at,
						created_at: goal.created_at,
						target: exportTarget(goal, names),
					}),
				),
		}),
	);
}

/** The name of an item's plan, for its `plan` key */
export function planNames(plans: Pick<PlanForExport, "id" | "name">[]) {
	const names = new Map(plans.map((plan) => [plan.id, plan.name]));
	return (planId: string | null | undefined) =>
		planId ? (names.get(planId) ?? null) : null;
}
