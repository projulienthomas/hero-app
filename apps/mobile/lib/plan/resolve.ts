// The active plan as the screens read it (ADR-0010): the plan, its programs, its main pathway and its
// tracks, its indicators and its goals. An item belongs to a plan through plan_id; one without a plan
// (plan_id null: created before plans, or kept apart on purpose) is shown with any plan. The active
// plan is profiles.active_plan_id when it is one of the user's plans not archived, else their first
// plan not archived. A user without any plan gets one made up on the spot, holding everything they
// have: nothing changes for them until they create one. Pure, unit-tested with `npm test`.

/** The columns of a plan this module reads (a plans row fits) */
export type PlanInput = {
	id: string;
	name: string;
	note: string | null;
	position: number;
	archived_at: string | null;
	created_at: string;
	dashboard_config: unknown;
};

/** Anything a plan holds: a program, a pathway or an indicator (missing plan_id: none) */
type Belonging = {
	id: string;
	plan_id?: string | null;
	archived_at: string | null;
};

type Goal = { id: string; plan_id: string; position: number; created_at: string };

/** The name of the plan made up for a user without one, and of the first one created for them */
export const DEFAULT_PLAN_NAME = "Mon plan";
export const PLAN_NAME_MAX = 60;
export const PLAN_NOTE_MAX = 4000;

export type PlanView<
	P extends Belonging,
	W extends Belonging,
	I extends Belonging,
	G extends Goal,
> = {
	/** null: the plan made up for a user without one */
	id: string | null;
	name: string;
	note: string | null;
	synthetic: boolean;
	/** The home screen's layout, read by the app only; {} when unset */
	dashboardConfig: Record<string, unknown>;
	/** Programs not archived, in the order given */
	programs: P[];
	/** The first pathway not archived, in the order given (position) */
	mainPathway: W | null;
	/** The other pathways not archived, followed in parallel */
	tracks: W[];
	/** Indicators not archived, in the order given */
	indicators: I[];
	/** The plan's goals in their order */
	goals: G[];
};

const byPosition = (
	a: { position: number; created_at: string },
	b: { position: number; created_at: string },
) => a.position - b.position || a.created_at.localeCompare(b.created_at);

/** The user's plans not archived, in their order */
export function currentPlans<T extends PlanInput>(plans: T[]): T[] {
	return plans.filter((plan) => plan.archived_at === null).sort(byPosition);
}

/** The active plan: the profile's when it is still current, else the first current one, else null */
export function activePlanOf<T extends PlanInput>(
	plans: T[],
	activePlanId: string | null | undefined,
): T | null {
	const current = currentPlans(plans);
	return (
		current.find((plan) => plan.id === activePlanId) ?? current[0] ?? null
	);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether an item shows with a plan: it belongs to it, or to no plan; never an archived one */
export function belongsTo(item: Belonging, planId: string | null): boolean {
	if (item.archived_at !== null) return false;
	const owner = item.plan_id ?? null;
	return planId === null || owner === null || owner === planId;
}

export function resolvePlan<
	P extends Belonging,
	W extends Belonging,
	I extends Belonging,
	G extends Goal,
>(input: {
	plans: PlanInput[];
	activePlanId: string | null | undefined;
	programs: P[];
	/** In their order, the main one first (usePathways gives them so) */
	pathways: W[];
	indicators: I[];
	goals: G[];
}): PlanView<P, W, I, G> {
	const plan = activePlanOf(input.plans, input.activePlanId);
	const planId = plan?.id ?? null;
	const pathways = input.pathways.filter((item) => belongsTo(item, planId));
	return {
		id: planId,
		name: plan?.name ?? DEFAULT_PLAN_NAME,
		note: plan?.note ?? null,
		synthetic: plan === null,
		dashboardConfig:
			plan && isObject(plan.dashboard_config) ? plan.dashboard_config : {},
		programs: input.programs.filter((item) => belongsTo(item, planId)),
		mainPathway: pathways[0] ?? null,
		tracks: pathways.slice(1),
		indicators: input.indicators.filter((item) => belongsTo(item, planId)),
		goals: planId
			? input.goals.filter((goal) => goal.plan_id === planId).sort(byPosition)
			: [],
	};
}

/** A plan name is 1 to 60 characters once trimmed, unique among the user's plans (case ignored) */
export function planNameIssue(
	name: string,
	plans: Pick<PlanInput, "id" | "name">[],
	id: string | null,
): string | null {
	const trimmed = name.trim();
	if (trimmed.length === 0) return "Donne un nom au plan.";
	if (trimmed.length > PLAN_NAME_MAX) {
		return `${PLAN_NAME_MAX} caractères au plus.`;
	}
	const key = trimmed.toLowerCase();
	if (
		plans.some(
			(plan) => plan.id !== id && plan.name.trim().toLowerCase() === key,
		)
	) {
		return "Un autre plan porte déjà ce nom.";
	}
	return null;
}
