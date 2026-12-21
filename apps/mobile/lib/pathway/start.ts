// Starting a pathway, and correcting a start made by mistake: the start transition the user confirms,
// what the database lets them change afterwards, and the words of it. A pathway without a transition
// has not started: none of its days is due, nothing counts its days, none of its reminders shows
// (activeDays, pathwayState and dueReminders already read it so). Pure, unit-tested with `npm test`.
import { addDays, daysBetween } from "../journal/dates.ts";
import type { DayKey, Stage, Transition } from "./model.ts";
import type { PathwayState, TimelineSegment } from "./position.ts";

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

/**
 * The pathway to offer to start before anything else: the main one (the first not archived), while it
 * has not started. A parallel pathway under way does not change that: it must never hide that the main
 * one is still waiting.
 */
export function pathwayToStart<
	T extends {
		archived_at: string | null;
		stages: unknown[];
		transitions: unknown[];
	},
>(pathways: T[]): T | null {
	const main = pathways.find((pathway) => pathway.archived_at === null);
	return main && main.transitions.length === 0 && main.stages.length > 0
		? main
		: null;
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

export const capitalized = (text: string) =>
	text[0].toUpperCase() + text.slice(1);

/** 1 during the first seven days of the current stage */
const weekOf = (daysInStage: number) => Math.ceil(daysInStage / 7);

/** Where a pathway stands: "Phase 1 sur 4 · semaine 2", "Pas encore commencé", "Terminé" */
export function placeText(
	stages: Stage[],
	state: Pick<PathwayState, "status" | "stageId" | "stageName" | "daysInStage">,
): string {
	if (state.status === "not_started") return "Pas encore commencé";
	if (state.status === "finished") return "Terminé";
	const week =
		state.daysInStage === null ? "" : ` · semaine ${weekOf(state.daysInStage)}`;
	const index = [...stages]
		.sort((a, b) => a.position - b.position)
		.findIndex((stage) => stage.id === state.stageId);
	return index >= 0
		? `${capitalized(stageWord(stages))} ${index + 1} sur ${stages.length}${week}`
		: `${state.stageName ?? "Étape supprimée"}${week}`;
}

/**
 * A stage's dates in one line: "Tu es ici · semaine 2 sur environ 3", "1er juin → 20 juin",
 * "Environ 4 semaines". `format` writes a day (shortDay on screen).
 */
export function stageDatesText(
	segment: Pick<
		TimelineSegment,
		"state" | "periods" | "expectedDays" | "from" | "to"
	>,
	format: (day: DayKey) => string,
): string {
	if (segment.state === "current") {
		const days = segment.periods[segment.periods.length - 1]?.days ?? 1;
		const expected =
			segment.expectedDays !== null && segment.expectedDays >= 14
				? ` sur environ ${Math.round(segment.expectedDays / 7)}`
				: "";
		return `Tu es ici · semaine ${weekOf(days)}${expected}`;
	}
	if (segment.state === "past") {
		return segment.periods
			.map(
				(period) =>
					`${format(period.from)} → ${period.to ? format(period.to) : "…"}`,
			)
			.join(", puis ");
	}
	if (segment.state === "skipped") return "Pas faite";
	return segment.expectedDays === null
		? "Durée libre"
		: capitalized(lengthText(segment.expectedDays));
}

/** What « Remettre au départ » erases and what it keeps, said before it is confirmed */
export function resetMessage(
	stages: Pick<Stage, "name">[],
	hasDoneReminders: boolean,
): string {
	return [
		`Le programme redevient « pas commencé ». Sa date de départ et les passages d’une ${stageWord(stages)} à l’autre sont effacés${hasDoneReminders ? ", et ses rappels faits redeviennent à faire" : ""}.`,
		"Ton journal, tes séances et le contenu du programme sont gardés.",
	].join("\n\n");
}

export type StartDates = {
	/** What follows the start: each reminder left to do with the day it falls on */
	moving: { label: string; day: DayKey }[];
	/** What keeps its date whatever the start: the reference period */
	fixed: { from: DayKey; to: DayKey } | null;
};

/** The dates of a pathway if it started on `day`: shown before a start is confirmed or corrected */
export function startDates(
	pathway: {
		baseline_from: DayKey | null;
		baseline_to: DayKey | null;
		reminders: { label: string; after_days: number; done_on: DayKey | null }[];
	},
	day: DayKey,
): StartDates {
	return {
		moving: pathway.reminders
			.filter((reminder) => reminder.done_on === null)
			.sort((a, b) => a.after_days - b.after_days)
			.map((reminder) => ({
				label: reminder.label,
				day: addDays(day, reminder.after_days),
			})),
		fixed:
			pathway.baseline_from && pathway.baseline_to
				? { from: pathway.baseline_from, to: pathway.baseline_to }
				: null,
	};
}

/** The day of the pathway a reference period starts on when it is set to the start: « Jour 2 » */
const REFERENCE_DAY = 2;

/** A reference period that can be set to a start, with the indicators asked during that same period */
export type ReferenceShift = {
	from: DayKey;
	to: DayKey;
	/** The same number of days, from the second day of the pathway */
	newFrom: DayKey;
	newTo: DayKey;
	indicators: { id: string; name: string }[];
};

/**
 * What setting the reference period to a start on `day` would change; null when there is nothing to:
 * no period, or already in place. A period of 7 days goes to days 2 to 8. It takes along only the
 * indicators of the pathway's own plan asked in exactly the same period: any other period, and any
 * other plan, is someone else's date. Never applied without the user's choice.
 */
export function referenceShift(
	pathway: {
		plan_id?: string | null;
		baseline_from: DayKey | null;
		baseline_to: DayKey | null;
	},
	indicators: {
		id: string;
		name: string;
		plan_id?: string | null;
		archived_at?: string | null;
		ask_from?: DayKey | null;
		ask_until?: DayKey | null;
	}[],
	day: DayKey,
): ReferenceShift | null {
	const { baseline_from: from, baseline_to: to } = pathway;
	if (!from || !to) return null;
	const newFrom = addDays(day, REFERENCE_DAY - 1);
	if (newFrom === from) return null;
	return {
		from,
		to,
		newFrom,
		newTo: addDays(newFrom, daysBetween(from, to)),
		indicators: pathway.plan_id
			? indicators
					.filter(
						(item) =>
							!item.archived_at &&
							item.plan_id === pathway.plan_id &&
							item.ask_from === from &&
							item.ask_until === to,
					)
					.map((item) => ({ id: item.id, name: item.name }))
			: [],
	};
}
