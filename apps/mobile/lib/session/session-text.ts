// What the session screens say of where the lifter is and of what is ahead: « Exercice 2 sur 3 · série 1
// sur 2 », « environ 12 min », the reps proposed for the next set. Pure, unit-tested with `npm test`.
import { defaultRange, type Measure } from "../program/default-prescription.ts";
import type { DoseSet } from "../program/dose-text.ts";
import type { SetTarget } from "../progression/engine.ts";
import {
	DEFAULT_REST_SECONDS,
	partLabel,
	type QueueStep,
} from "./set-queue.ts";

const plural = (count: number, word: string) =>
	`${count} ${word}${count > 1 ? "s" : ""}`;

/** The slots of the queue, in the order they are first done */
export function slotOrder(queue: Pick<QueueStep, "slotId">[]): string[] {
	return [...new Set(queue.map((step) => step.slotId))];
}

/** « Exercice 2 sur 3 »; nothing for a session of one exercise */
export function exerciseText(queue: QueueStep[], step: QueueStep) {
	const slots = slotOrder(queue);
	return slots.length > 1
		? `Exercice ${slots.indexOf(step.slotId) + 1} sur ${slots.length}`
		: null;
}

/** « série 1 sur 2 », « échauffement 1 sur 3 », « série 2 sur 3 · côté gauche » */
export function setText(queue: QueueStep[], step: QueueStep): string {
	const alike = queue.filter(
		(other) =>
			other.slotId === step.slotId &&
			other.kind === step.kind &&
			other.side !== "right",
	).length;
	const side =
		step.side === "left"
			? " · côté gauche"
			: step.side === "right"
				? " · côté droit"
				: "";
	const counted = step.kind !== "cheat" && step.kind !== "switch";
	return `${partLabel(step)}${counted ? ` sur ${alike}` : ""}${side}`;
}

/** Where the lifter is, the same words on every screen */
export function positionText(
	queue: QueueStep[],
	step: QueueStep,
	isQuick: boolean,
): string {
	const text = [
		exerciseText(queue, step),
		// An exercise of a « Routine express » is done in one go
		isQuick ? null : setText(queue, step),
	]
		.filter(Boolean)
		.join(" · ");
	return text.replace(/^./, (c) => c.toUpperCase());
}

export type TimedSlot = {
	set_prescriptions: DoseSet[];
	rest_seconds?: number | null;
	measure: Measure;
	unilateral: boolean;
};

/** Seconds for one rep without a hold */
const REP_SECONDS = 4;
/** Meters walked in a second */
const METERS_PER_SECOND = 1;
const DEFAULT_SET_COUNT = 3;

function setSeconds(set: DoseSet, measure: Measure): number {
	if (set.distance_m) return set.distance_m / METERS_PER_SECOND;
	const low = set.rep_min ?? set.rep_max ?? defaultRange(measure).min;
	const high = set.rep_max ?? set.rep_min ?? defaultRange(measure).max;
	const middle = (low + high) / 2;
	if (measure === "duration") return middle;
	return middle * (set.hold_seconds ? set.hold_seconds + 1 : REP_SECONDS);
}

/** How long the exercises take, in minutes: the sets on each side, and the rests between them */
export function approximateMinutes(
	slots: TimedSlot[],
	options: { rests: boolean },
): number {
	const seconds = slots.reduce((total, slot, index) => {
		const range = defaultRange(slot.measure);
		const sets: DoseSet[] =
			slot.set_prescriptions.length > 0
				? slot.set_prescriptions
				: Array.from({ length: DEFAULT_SET_COUNT }, () => ({
						rep_min: range.min,
						rep_max: range.max,
					}));
		const work = sets.reduce(
			(sum, set) =>
				sum + setSeconds(set, slot.measure) * (slot.unilateral ? 2 : 1),
			0,
		);
		// No rest after the very last set
		const rests = index === slots.length - 1 ? sets.length - 1 : sets.length;
		return (
			total +
			work +
			(options.rests ? rests * (slot.rest_seconds ?? DEFAULT_REST_SECONDS) : 0)
		);
	}, 0);
	const minutes = Math.max(1, Math.round(seconds / 60));
	// Past ten minutes, an estimate to the minute would be a pretence
	return minutes <= 10 ? minutes : Math.round(minutes / 5) * 5;
}

/** « 3 exercices · environ 12 min » */
export function outlineText(exercises: number, minutes: number): string {
	return `${plural(exercises, "exercice")} · environ ${minutes} min`;
}

/**
 * The reps (or seconds) a set starts from, so that a set done as planned takes one tap: the only value
 * when the range has one, what was done last time when it is still in the range, else the bottom of the
 * range, never the top: a tap must not claim more than what was asked.
 */
export function proposedCount(
	target: Pick<SetTarget, "repMin" | "repMax" | "reason"> | null,
	prescription: Pick<DoseSet, "rep_min" | "rep_max"> | null,
	last: number | null,
): number | null {
	const min =
		target?.repMin ?? prescription?.rep_min ?? prescription?.rep_max ?? null;
	const max =
		target?.repMax ?? prescription?.rep_max ?? prescription?.rep_min ?? null;
	if (min === null || max === null) return last;
	if (
		last !== null &&
		last >= min &&
		last <= max &&
		target?.reason === "repeat"
	)
		return last;
	return min;
}

/** « 3 exercices · 8 séries · 24 min »: what the end of a session says of it */
export function doneText(input: {
	exercises: number;
	sets: number;
	startedAt: string;
	finishedAt: string;
}): string {
	const minutes = Math.round(
		(new Date(input.finishedAt).getTime() -
			new Date(input.startedAt).getTime()) /
			60_000,
	);
	return [
		plural(input.exercises, "exercice"),
		plural(input.sets, "série"),
		// Resumed the next day, the time between the two says nothing
		minutes >= 1 && minutes <= 6 * 60 ? `${minutes} min` : null,
	]
		.filter(Boolean)
		.join(" · ");
}
