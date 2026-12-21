// A pathway as the screens show it: where it stands, its timeline, the evaluation of its current
// stage and what the app proposes, from the rows of the pathway and the user's journal and sessions.
// Pure, unit-tested with `npm test`.
import { daysBetween } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import {
	evaluateStage,
	type EvalContext,
	type StageEvaluation,
} from "./criteria.ts";
import type {
	ActiveDay,
	Criterion,
	CriterionGroup,
	DayKey,
	PerformanceFact,
	SessionFact,
	Stage,
	StageDay,
	Transition,
} from "./model.ts";
import {
	pathwayState,
	timeline,
	type PathwayState,
	type TimelineSegment,
} from "./position.ts";
import { proposeTransition, type Proposal } from "./proposal.ts";

/** A pathway with its rows (a PathwayDetail fits) */
export type PathwayInput = {
	id: string;
	name: string;
	archived_at: string | null;
	/** The plan it is in (ADR-0011) */
	plan_id?: string | null;
	baseline_from: DayKey | null;
	baseline_to: DayKey | null;
	stages: (Stage & { day_ids: string[] })[];
	groups: CriterionGroup[];
	criteria: Criterion[];
	transitions: Transition[];
};

export type JournalAndSessions = {
	today: DayKey;
	indicators: Pick<Indicator, "id" | "name" | "kind" | "unit" | "cadence">[];
	entries: Entry[];
	sessions: SessionFact[];
	/** Every program day (activeDays without the stages) */
	programDays: ActiveDay[];
	/** The movements done, for performance criteria (missing: none) */
	performances?: PerformanceFact[];
};

export type PathwayOverview = {
	state: PathwayState;
	segments: TimelineSegment[];
	/** The current stage's criteria evaluated; null when no stage is current */
	evaluation: StageEvaluation | null;
	proposal: Proposal | null;
};

/** Pathways not archived, the main one first */
export function currentPathways<T extends PathwayInput>(pathways: T[]): T[] {
	return pathways.filter((pathway) => pathway.archived_at === null);
}

/** The context a stage's criteria are evaluated in, from the day it was entered */
export function stageContext(
	pathway: PathwayInput,
	stageId: string,
	enteredOn: DayKey,
	data: JournalAndSessions,
): EvalContext {
	return {
		today: data.today,
		enteredOn,
		indicators: data.indicators,
		entries: data.entries,
		sessions: data.sessions,
		days: data.programDays,
		stageDayIds:
			pathway.stages.find((stage) => stage.id === stageId)?.day_ids ?? [],
		baseline:
			pathway.baseline_from && pathway.baseline_to
				? { from: pathway.baseline_from, to: pathway.baseline_to }
				: null,
		performances: data.performances ?? [],
		movements: criterionMovements(pathway.criteria),
	};
}

/** The movements performance criteria read, with the names read along with them */
export function criterionMovements(
	criteria: Criterion[],
): { id: string; name: string }[] {
	const movements = new Map<string, string>();
	for (const c of criteria) {
		if (c.kind === "performance" && c.movement_id) {
			movements.set(c.movement_id, c.movement?.name ?? "?");
		}
	}
	return [...movements].map(([id, name]) => ({ id, name }));
}

/** The movements the performance criteria of the pathways not archived read, to fetch their sets */
export function performanceMovementIds(pathways: PathwayInput[]): string[] {
	return [
		...new Set(
			currentPathways(pathways).flatMap((pathway) =>
				criterionMovements(pathway.criteria).map((movement) => movement.id),
			),
		),
	].sort();
}

export function overviewOf(
	pathway: PathwayInput,
	data: JournalAndSessions,
	snoozes: Record<string, DayKey>,
): PathwayOverview {
	const state = pathwayState(
		pathway.id,
		pathway.stages,
		pathway.transitions,
		data.today,
	);
	const segments = timeline(pathway.stages, pathway.transitions, data.today);
	if (state.status !== "active" || !state.stageId || !state.enteredOn) {
		return { state, segments, evaluation: null, proposal: null };
	}
	const evaluation = evaluateStage(
		state.stageId,
		pathway.criteria,
		pathway.groups,
		stageContext(pathway, state.stageId, state.enteredOn, data),
	);
	const proposal = proposeTransition(
		pathway.stages,
		state,
		evaluation,
		snoozes[state.stageId] ?? null,
		data.today,
	);
	return { state, segments, evaluation, proposal };
}

/** The links of every stage to its program days, and where each pathway stands, for activeDays */
export function stageLinks(
	pathways: PathwayInput[],
	today: DayKey,
): {
	stageDays: StageDay[];
	states: (PathwayState & { planId: string | null })[];
} {
	const current = currentPathways(pathways);
	return {
		stageDays: current.flatMap((pathway) =>
			pathway.stages.flatMap((stage) =>
				stage.day_ids.map((dayId) => ({
					stage_id: stage.id,
					program_day_id: dayId,
				})),
			),
		),
		states: current.map((pathway) => ({
			...pathwayState(pathway.id, pathway.stages, pathway.transitions, today),
			planId: pathway.plan_id ?? null,
		})),
	};
}

/** Day of the pathway (1 on the day it started) and the sum of the indicative lengths */
export function pathwayFigures(
	pathway: Pick<PathwayInput, "stages">,
	state: PathwayState,
	today: DayKey,
): { day: number | null; expectedTotal: number | null } {
	const expected = pathway.stages
		.map((stage) => stage.expected_days)
		.filter((value): value is number => value !== null);
	const end = state.finishedOn ?? today;
	return {
		day:
			state.startedOn === null ? null : daysBetween(state.startedOn, end) + 1,
		expectedTotal:
			expected.length > 0
				? expected.reduce((sum, value) => sum + value, 0)
				: null,
	};
}
