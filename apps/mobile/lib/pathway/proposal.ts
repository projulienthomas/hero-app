// What the app proposes from the evaluation of the current stage: step back, an alert, move on, or
// the manual criteria left to confirm. A proposal is never applied: the user confirms a transition
// or ignores it. Stepping back comes first, then an alert, then moving on; nothing moves on while a
// watch rule holds. Pure, unit-tested with `npm test`.
import { addDays } from "../journal/dates.ts";
import {
	isTriggered,
	type CriterionResult,
	type StageEvaluation,
} from "./criteria.ts";
import type { DayKey, Stage } from "./model.ts";
import type { PathwayState } from "./position.ts";
import { nextStage, previousStage } from "./position.ts";

export type Proposal =
	| { kind: "retreat"; toStageId: string; reasons: string[] }
	/** The words of the watch rules, written by the user */
	| { kind: "alert"; reasons: string[] }
	/** toStageId null: the pathway is finished */
	| { kind: "advance"; toStageId: string | null; reasons: string[] }
	/** Everything measurable is met: only manual criteria are left */
	| { kind: "confirm_needed"; pending: string[] };

/** How long "Plus tard" silences a stage's alert or step back */
export const SNOOZE_DAYS = 7;

export function snoozeUntil(today: DayKey): DayKey {
	return addDays(today, SNOOZE_DAYS);
}

/** "Indicateur A à 7 ou plus…" or the user's own message */
export function reasonOf(result: CriterionResult): string {
	return result.criterion.label ?? `${result.rule} (${result.text})`;
}

export function proposeTransition(
	stages: Stage[],
	state: PathwayState,
	evaluation: StageEvaluation,
	snoozedUntil: DayKey | null,
	today: DayKey,
): Proposal | null {
	if (state.status !== "active" || state.stageId === null) return null;
	const snoozed = snoozedUntil !== null && today < snoozedUntil;

	const triggered = evaluation.watch.filter(isTriggered);
	if (triggered.length > 0) {
		if (snoozed) return null;
		const retreats = triggered.filter(
			(result) => result.criterion.watch_action === "retreat",
		);
		const previous = previousStage(stages, state.stageId);
		// Stepping back from the first stage has nowhere to go: it is an alert
		if (retreats.length > 0 && previous) {
			return {
				kind: "retreat",
				toStageId: previous.id,
				reasons: retreats.map(reasonOf),
			};
		}
		return { kind: "alert", reasons: triggered.map(reasonOf) };
	}

	if (evaluation.total === 0) return null;
	if (evaluation.passable) {
		const next = nextStage(stages, state.stageId);
		return {
			kind: "advance",
			toStageId: next?.id ?? null,
			reasons: [
				...evaluation.advance.map(
					(result) => `${result.rule} : ${result.text}`,
				),
				...evaluation.groups.map(
					(group) => `${group.group.label ?? "Groupe"} : ${group.text}`,
				),
			],
		};
	}
	if (evaluation.pending.length > 0) {
		return {
			kind: "confirm_needed",
			pending: evaluation.pending.map((result) => result.criterion.label ?? ""),
		};
	}
	return null;
}
