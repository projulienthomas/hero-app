// Where a pathway stands: its current stage, read from the dated transitions (the only source of
// truth, ADR-0004), and the timeline of its stages with their real or indicative lengths. Pure,
// unit-tested with `npm test`.
import { daysBetween } from "../journal/dates.ts";
import type { DayKey, Stage, Transition, TransitionKind } from "./model.ts";

export type PathwayState = {
	pathwayId: string;
	status: "not_started" | "active" | "finished";
	/** The current stage; null when not started, finished, or when the stage was deleted */
	stageId: string | null;
	/** The current stage's name, kept by the transition when the stage was deleted */
	stageName: string | null;
	/** The day the current stage was entered (the finish day once finished) */
	enteredOn: DayKey | null;
	/** 1 on the day the stage was entered */
	daysInStage: number | null;
	startedOn: DayKey | null;
	finishedOn: DayKey | null;
	lastTransition: Transition | null;
};

/** Transitions in the order they happened: by day, then by when they were written */
export function orderedTransitions<T extends Transition>(
	transitions: T[],
	today: DayKey,
): T[] {
	return transitions
		.filter((transition) => transition.effective_on <= today)
		.sort(
			(a, b) =>
				a.effective_on.localeCompare(b.effective_on) ||
				a.created_at.localeCompare(b.created_at),
		);
}

export function pathwayState(
	pathwayId: string,
	stages: Stage[],
	transitions: Transition[],
	today: DayKey,
): PathwayState {
	const ordered = orderedTransitions(transitions, today);
	const last = ordered[ordered.length - 1] ?? null;
	const base: PathwayState = {
		pathwayId,
		status: "not_started",
		stageId: null,
		stageName: null,
		enteredOn: null,
		daysInStage: null,
		startedOn: ordered[0]?.effective_on ?? null,
		finishedOn: null,
		lastTransition: last,
	};
	if (!last) return base;
	if (last.kind === "finish") {
		return {
			...base,
			status: "finished",
			enteredOn: last.effective_on,
			finishedOn: last.effective_on,
		};
	}
	const stage = stages.find((item) => item.id === last.to_stage_id) ?? null;
	return {
		...base,
		status: "active",
		stageId: stage?.id ?? null,
		stageName: stage?.name ?? last.to_stage_name,
		enteredOn: last.effective_on,
		daysInStage: daysBetween(last.effective_on, today) + 1,
	};
}

export type StagePeriod = {
	from: DayKey;
	/** The day the stage was left; null while it is current */
	to: DayKey | null;
	days: number;
};

export type TimelineSegment = {
	stageId: string;
	name: string;
	position: number;
	state: "past" | "current" | "upcoming" | "skipped";
	/** First day in the stage and day it was last left (null while current) */
	from: DayKey | null;
	to: DayKey | null;
	/** Real days spent in the stage, over every visit; null when never visited */
	days: number | null;
	expectedDays: number | null;
	/** More than one after stepping back to it */
	visits: number;
	periods: StagePeriod[];
};

/**
 * Every stage in order with what happened in it. A past stage counts its days up to the day it was
 * left; the current one counts today. A stage never visited is upcoming, or skipped when a later
 * stage was visited or the pathway is finished.
 */
export function timeline(
	stages: Stage[],
	transitions: Transition[],
	today: DayKey,
): TimelineSegment[] {
	const ordered = orderedTransitions(transitions, today);
	const periods = new Map<string, StagePeriod[]>();
	ordered.forEach((transition, index) => {
		if (transition.kind === "finish" || transition.to_stage_id === null) return;
		const next = ordered[index + 1];
		const period: StagePeriod = next
			? {
					from: transition.effective_on,
					to: next.effective_on,
					days: daysBetween(transition.effective_on, next.effective_on),
				}
			: {
					from: transition.effective_on,
					to: null,
					days: daysBetween(transition.effective_on, today) + 1,
				};
		periods.set(transition.to_stage_id, [
			...(periods.get(transition.to_stage_id) ?? []),
			period,
		]);
	});
	const state = pathwayState("", stages, transitions, today);
	const sorted = [...stages].sort((a, b) => a.position - b.position);
	const lastVisited = Math.max(
		-1,
		...sorted.flatMap((stage, index) => (periods.has(stage.id) ? [index] : [])),
	);

	return sorted.map((stage, index) => {
		const visits = periods.get(stage.id) ?? [];
		const isCurrent = state.status === "active" && state.stageId === stage.id;
		return {
			stageId: stage.id,
			name: stage.name,
			position: stage.position,
			state: isCurrent
				? "current"
				: visits.length > 0
					? "past"
					: index < lastVisited || state.status === "finished"
						? "skipped"
						: "upcoming",
			from: visits[0]?.from ?? null,
			to: visits.length > 0 ? visits[visits.length - 1].to : null,
			days:
				visits.length > 0
					? visits.reduce((sum, period) => sum + period.days, 0)
					: null,
			expectedDays: stage.expected_days,
			visits: visits.length,
			periods: visits,
		};
	});
}

/** What a change from one stage to another is: start, finish, the next one, back, or a jump */
export function transitionKind(
	stages: Stage[],
	fromId: string | null,
	toId: string | null,
): TransitionKind {
	if (toId === null) return "finish";
	const from = stages.find((stage) => stage.id === fromId);
	if (!from) return "start";
	const sorted = [...stages].sort((a, b) => a.position - b.position);
	const fromIndex = sorted.findIndex((stage) => stage.id === from.id);
	const toIndex = sorted.findIndex((stage) => stage.id === toId);
	if (toIndex === fromIndex + 1) return "advance";
	if (toIndex >= 0 && toIndex < fromIndex) return "retreat";
	return "jump";
}

/** The stage after a stage, by position; null after the last one */
export function nextStage<T extends Stage>(
	stages: T[],
	stageId: string,
): T | null {
	const sorted = [...stages].sort((a, b) => a.position - b.position);
	const index = sorted.findIndex((stage) => stage.id === stageId);
	return index >= 0 ? (sorted[index + 1] ?? null) : null;
}

/** The stage before a stage, by position; null before the first one */
export function previousStage<T extends Stage>(
	stages: T[],
	stageId: string,
): T | null {
	const sorted = [...stages].sort((a, b) => a.position - b.position);
	const index = sorted.findIndex((stage) => stage.id === stageId);
	return index > 0 ? sorted[index - 1] : null;
}
