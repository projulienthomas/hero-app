// Starting a pathway, and correcting a start made by mistake: the start transition the user confirms,
// what the database lets them change afterwards, and the words of it. A pathway without a transition
// has not started: none of its days is due, nothing counts its days, none of its reminders shows
// (activeDays, pathwayState and dueReminders already read it so). Pure, unit-tested with `npm test`.
import type { DayKey, Stage, Transition } from "./model.ts";

/** What the user calls a stage: « phase » when their own names say so, else « étape » */
export function stageWord(stages: Pick<Stage, "name">[]): "phase" | "étape" {
	return stages.length > 0 &&
		stages.every((stage) => /^\s*phase\b/i.test(stage.name))
		? "phase"
		: "étape";
}

/** "10 jours", "environ 19 semaines": the indicative length of a stage or of a whole pathway */
export function lengthText(days: number): string {
	if (days < 14) return `${days} jour${days > 1 ? "s" : ""}`;
	return `environ ${Math.round(days / 7)} semaines`;
}

/** "4 phases · environ 19 semaines"; the length only when every stage has one */
export function pathwaySizeText(
	stages: Pick<Stage, "name" | "expected_days">[],
): string {
	const word = stageWord(stages);
	const count = `${stages.length} ${word}${stages.length > 1 ? "s" : ""}`;
	const total = stages.reduce(
		(sum, stage) => sum + (stage.expected_days ?? 0),
		0,
	);
	const isKnown =
		stages.length > 0 && stages.every((stage) => stage.expected_days !== null);
	return isKnown ? `${count} · ${lengthText(total)}` : count;
}

/** The start a tap on « Commencer » writes; null for a pathway that has no stage to start with */
export function startTransition(
	pathway: { id: string; stages: Stage[] },
	day: DayKey,
) {
	const first = [...pathway.stages].sort((a, b) => a.position - b.position)[0];
	if (!first) return null;
	return {
		pathway_id: pathway.id,
		from_stage_id: null,
		to_stage_id: first.id,
		kind: "start" as const,
		effective_on: day,
		proposed: false,
		reason: null,
		note: null,
	};
}

/**
 * The start whose date can still be changed; null otherwise. The database refuses a transition dated
 * before another one of the pathway, whatever their order: once a stage was passed, the start can no
 * longer move. Cancelling that passage, or going back to the start, makes it possible again.
 */
export function movableStart<T extends Transition>(transitions: T[]): T | null {
	return transitions.length === 1 && transitions[0].kind !== "finish"
		? transitions[0]
		: null;
}
