// The plans of an import file (docs/IMPORT.md, ADR-0011): the plans to create, the items to put in a
// plan, the goals to add, and the plan to follow. Called by planImport once the indicators, programs
// and pathways of the file are planned, with what resolves their names. Idempotent by name: a plan the
// account has is reused as it is, a goal the plan has (by title) is left as it is, an item already in
// another plan stays there. Pure, unit-tested with `npm test`.
import type { DayRef, ImportDocument, ImportGoal } from "../pathway/import.ts";

export type PlanInsert = {
	id: string;
	owner_id: string;
	name: string;
	note: string | null;
	position: number;
	archived_at: string | null;
};

export type GoalInsert = {
	id: string;
	owner_id: string;
	plan_id: string;
	horizon: "short" | "medium" | "long";
	title: string;
	note: string | null;
	target_date: string | null;
	target_kind: "manual" | "indicator" | "stage" | "sessions" | "performance";
	target_config: Record<string, unknown>;
	achieved_at: string | null;
	position: number;
	/** When the goal was written, from the file: a window without a length starts that day */
	created_at?: string;
};

export type PlanLink = {
	table: "indicators" | "programs" | "pathways";
	id: string;
	plan_id: string;
};

export type PlanStep =
	| { kind: "plan"; label: string; row: PlanInsert }
	/** Items of the file put in their plan */
	| { kind: "plan_links"; label: string; links: PlanLink[] }
	| { kind: "goals"; label: string; rows: GoalInsert[] }
	/** The plan followed, for an account that follows none */
	| { kind: "active_plan"; label: string; userId: string; planId: string };

/** The account's plans and goals (rows of usePlans and useGoals fit) */
export type PlansContext = {
	plans?: {
		id: string;
		name: string;
		position: number;
		archived_at: string | null;
	}[];
	goals?: { plan_id: string; title: string; position: number }[];
	activePlanId?: string | null;
};

/** An item of the file once planned: its id, and its plan in the account (undefined: created now) */
type Planned = { id: string; existingPlanId: string | null | undefined };

export type PlansInput = {
	doc: ImportDocument;
	ctx: PlansContext;
	userId: string;
	now: string;
	newId: () => string;
	indicator: (name: string) => { id: string; kind: string } | null;
	/** By index in the file's lists */
	indicatorAt: (index: number) => Planned | null;
	programAt: (index: number) => Planned | null;
	pathwayAt: (index: number) => Planned | null;
	day: (ref: DayRef, path: string) => string | null;
	pathway: (
		name: string,
	) => { id: string; stages: { id: string; name: string }[] } | null;
	fail: (path: string, message: string) => null;
};

export type PlansResult = {
	steps: PlanStep[];
	warnings: string[];
	summary: { plans: { created: string[]; existing: string[] }; goals: number };
};

const key = (name: string) => name.trim().toLowerCase();
const blankToNull = (value: string | null | undefined) =>
	value && value.trim() !== "" ? value.trim() : null;

export function planPlans(input: PlansInput): PlansResult {
	const { doc, ctx } = input;
	const steps: PlanStep[] = [];
	const warnings: string[] = [];
	const summary: PlansResult["summary"] = {
		plans: { created: [], existing: [] },
		goals: 0,
	};

	// Plans by name: the account's, then the file's new ones
	const plans = new Map<
		string,
		{ id: string; name: string; archived: boolean }
	>();
	for (const plan of ctx.plans ?? []) {
		plans.set(key(plan.name), {
			id: plan.id,
			name: plan.name,
			archived: plan.archived_at !== null,
		});
	}
	let position = Math.max(
		-1,
		...(ctx.plans ?? []).map((plan) => plan.position),
	);
	for (const plan of doc.plans ?? []) {
		const name = plan.name.trim();
		const existing = plans.get(key(name));
		if (existing) {
			summary.plans.existing.push(existing.name);
			continue;
		}
		position += 1;
		const row: PlanInsert = {
			id: input.newId(),
			owner_id: input.userId,
			name,
			note: blankToNull(plan.note),
			position,
			archived_at: plan.archived ? input.now : null,
		};
		steps.push({ kind: "plan", label: `Plan « ${name} »`, row });
		plans.set(key(name), {
			id: row.id,
			name,
			archived: Boolean(plan.archived),
		});
		summary.plans.created.push(name);
	}

	// Items in their plan: one created now, or one in no plan yet; one in another plan stays there
	const links: PlanLink[] = [];
	const link = (
		table: PlanLink["table"],
		planned: Planned | null,
		planName: string | null | undefined,
		itemName: string,
		path: string,
	) => {
		if (!planName || !planned) return;
		const plan = plans.get(key(planName));
		if (!plan) {
			input.fail(
				path,
				`plan inconnu « ${planName.trim()} » : ni dans ce fichier, ni dans ton compte`,
			);
			return;
		}
		const current = planned.existingPlanId;
		if (current === plan.id) return;
		if (current) {
			warnings.push(
				`« ${itemName.trim()} » est déjà dans un autre plan : il y reste.`,
			);
			return;
		}
		links.push({ table, id: planned.id, plan_id: plan.id });
	};
	(doc.indicators ?? []).forEach((item, i) =>
		link(
			"indicators",
			input.indicatorAt(i),
			item.plan,
			item.name,
			`indicators[${i}].plan`,
		),
	);
	(doc.programs ?? []).forEach((item, i) =>
		link(
			"programs",
			input.programAt(i),
			item.plan,
			item.name,
			`programs[${i}].plan`,
		),
	);
	(doc.pathways ?? []).forEach((item, i) =>
		link(
			"pathways",
			input.pathwayAt(i),
			item.plan,
			item.name,
			`pathways[${i}].plan`,
		),
	);
	if (links.length > 0) {
		steps.push({ kind: "plan_links", label: "Rattachement aux plans", links });
	}

	// Goals, by title in their plan
	const rows: GoalInsert[] = [];
	(doc.plans ?? []).forEach((plan, p) => {
		const planId = plans.get(key(plan.name))?.id as string;
		const saved = (ctx.goals ?? []).filter((goal) => goal.plan_id === planId);
		let goalPosition = Math.max(-1, ...saved.map((goal) => goal.position));
		(plan.goals ?? []).forEach((goal, g) => {
			if (saved.some((row) => key(row.title) === key(goal.title))) return;
			const target = targetOf(goal, `plans[${p}].goals[${g}].target`, input);
			if (!target) return;
			goalPosition += 1;
			rows.push({
				id: input.newId(),
				owner_id: input.userId,
				plan_id: planId,
				horizon: goal.horizon,
				title: goal.title.trim(),
				note: blankToNull(goal.note),
				target_date: goal.target_date ?? null,
				...target,
				achieved_at: goal.achieved_at ?? null,
				position: goalPosition,
				...(goal.created_at ? { created_at: goal.created_at } : {}),
			});
		});
	});
	if (rows.length > 0) {
		steps.push({ kind: "goals", label: "Objectifs", rows });
		summary.goals = rows.length;
	}

	// The plan followed: only for an account that follows none
	if (!ctx.activePlanId) {
		const active = (doc.plans ?? []).find(
			(plan) => plan.active && !plan.archived,
		);
		const found = active ? plans.get(key(active.name)) : undefined;
		const planId = found?.id;
		// A plan archived in the account cannot be followed: the database would refuse it
		if (found?.archived) {
			warnings.push(
				`« ${found.name} » est archivé dans ton compte : il n’est pas suivi.`,
			);
		} else if (planId) {
			steps.push({
				kind: "active_plan",
				label: `Plan suivi : « ${active?.name.trim()} »`,
				userId: input.userId,
				planId,
			});
		}
	}

	return { steps, warnings, summary };
}

// A goal's target as goals.target_config holds it, every name turned into its id
function targetOf(
	goal: ImportGoal,
	path: string,
	input: PlansInput,
): Pick<GoalInsert, "target_kind" | "target_config"> | null {
	const target = goal.target ?? { kind: "manual" as const };
	switch (target.kind) {
		case "manual":
			return { target_kind: "manual", target_config: {} };
		case "performance": {
			const { kind: _kind, ...config } = target;
			return { target_kind: "performance", target_config: config };
		}
		case "indicator": {
			const indicator = input.indicator(target.indicator);
			if (!indicator) {
				return input.fail(
					`${path}.indicator`,
					`indicateur inconnu « ${target.indicator.trim()} » : ni dans ce fichier, ni dans ton journal`,
				);
			}
			if (indicator.kind === "choice") {
				return input.fail(
					`${path}.indicator`,
					`« ${target.indicator.trim()} » est un indicateur à choix : un objectif ne peut pas le lire`,
				);
			}
			return {
				target_kind: "indicator",
				target_config: {
					indicator_id: indicator.id,
					aggregate: target.aggregate,
					comparator: target.comparator,
					threshold: target.threshold,
					window_days: target.window_days,
					min_entries: target.min_entries,
					...(target.count_min ? { count_min: target.count_min } : {}),
				},
			};
		}
		case "sessions": {
			const dayId = target.day ? input.day(target.day, `${path}.day`) : null;
			if (target.day && !dayId) return null;
			const adherence = target.measure === "adherence";
			return {
				target_kind: "sessions",
				target_config: {
					session_measure: target.measure,
					...(adherence
						? { threshold: target.threshold }
						: { count_min: target.count_min }),
					window_days: target.window_days ?? null,
					program_day_id: dayId,
				},
			};
		}
		case "stage": {
			const pathway = input.pathway(target.pathway);
			if (!pathway) {
				return input.fail(
					`${path}.pathway`,
					`parcours inconnu « ${target.pathway.trim()} »`,
				);
			}
			const stage = pathway.stages.find(
				(row) => key(row.name) === key(target.stage),
			);
			if (!stage) {
				return input.fail(
					`${path}.stage`,
					`étape inconnue « ${target.stage.trim()} » dans « ${target.pathway.trim()} »`,
				);
			}
			return {
				target_kind: "stage",
				target_config: { pathway_id: pathway.id, stage_id: stage.id },
			};
		}
	}
}
