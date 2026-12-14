// What the « Mon plan » tab writes: the current stage in one short line (« Jour 12 / ~28 j »), its
// criteria (« 3/5 critères »), the stages of the main pathway as a frieze, a program day's cadence and
// mode in a few words, and the plan's days split between those of the current stages and the others.
// The words describe the user's own program, never advice (docs/PRODUCT.md, principle 7). Pure,
// unit-tested with `npm test`.
import type { ActiveDay, StageDay } from "../pathway/model.ts";
import type { PathwayState, TimelineSegment } from "../pathway/position.ts";

/** « Jour 12 / ~28 j »; « Jour 12 » without an indicative length; null when no stage is current */
export function stageDayText(
	daysInStage: number | null,
	expectedDays: number | null,
): string | null {
	if (daysInStage === null) return null;
	return expectedDays
		? `Jour ${daysInStage} / ~${expectedDays} j`
		: `Jour ${daysInStage}`;
}

/** « 3/5 critères », « 1/1 critère »; null without criteria */
export function criteriaCountText(met: number, total: number): string | null {
	if (total === 0) return null;
	return `${met}/${total} ${total > 1 ? "critères" : "critère"}`;
}

export type FriezeStep = {
	id: string;
	/** 1 for the first stage */
	number: number;
	name: string;
	state: TimelineSegment["state"];
};

/** The stages of a pathway in their order (a timeline's segments), numbered from 1 */
export function friezeSteps(segments: TimelineSegment[]): FriezeStep[] {
	return [...segments]
		.sort((a, b) => a.position - b.position)
		.map((segment, index) => ({
			id: segment.stageId,
			number: index + 1,
			name: segment.name,
			state: segment.state,
		}));
}

/**
 * A program day's cadence in a few words: « 2× / jour · 3 h entre deux », « 3× / semaine », « En
 * rotation » for a free day (it comes in its program's rotation)
 */
export function cadenceShortText(
	cadence: ActiveDay["cadence"],
	count: number | null,
	minGapHours: number | null,
): string {
	const base =
		cadence === "free" || count === null
			? "En rotation"
			: `${count}× / ${cadence === "per_day" ? "jour" : "semaine"}`;
	return minGapHours === null ? base : `${base} · ${minGapHours} h entre deux`;
}

/** How a day is run */
export function executionModeText(mode: "guided" | "quick"): string {
	return mode === "quick" ? "Routine express" : "Séance guidée";
}

export type PlanDayRow<D extends ActiveDay = ActiveDay> = {
	day: D;
	/** The stages the day is linked to, in the pathways' order; empty: done whatever the stage */
	stageNames: string[];
};

/**
 * The plan's program days in two groups: those expected now (linked to no stage, or to a current
 * one, as activeDays keeps them) and the others, linked only to stages that are not current. Both in
 * the programs' and the days' order.
 */
export function planDayGroups<D extends ActiveDay>(input: {
	/** Every day of the plan's programs not archived (activeDays without the stages) */
	days: D[];
	stageDays: StageDay[];
	states: Pick<PathwayState, "status" | "stageId">[];
	/** Every stage of the plan's pathways, in their order */
	stages: { id: string; name: string }[];
}): { current: PlanDayRow<D>[]; others: PlanDayRow<D>[] } {
	const currentStages = new Set(
		input.states.flatMap((state) =>
			state.status === "active" && state.stageId ? [state.stageId] : [],
		),
	);
	const current: PlanDayRow<D>[] = [];
	const others: PlanDayRow<D>[] = [];
	for (const day of input.days) {
		const linked = input.stageDays
			.filter((link) => link.program_day_id === day.id)
			.map((link) => link.stage_id);
		const stageNames = input.stages
			.filter((stage) => linked.includes(stage.id))
			.map((stage) => stage.name);
		const row = { day, stageNames };
		if (
			linked.length === 0 ||
			linked.some((stageId) => currentStages.has(stageId))
		) {
			current.push(row);
		} else {
			others.push(row);
		}
	}
	return { current, others };
}

/** The plan's long-term goal shown under its name: the first not reached yet, else the first */
export function headlineGoal<
	G extends {
		horizon: string;
		achieved_at: string | null;
		position: number;
		created_at: string;
	},
>(goals: G[]): G | null {
	const long = goals
		.filter((goal) => goal.horizon === "long")
		.sort(
			(a, b) =>
				a.position - b.position || a.created_at.localeCompare(b.created_at),
		);
	return long.find((goal) => goal.achieved_at === null) ?? long[0] ?? null;
}
