// The « Routine express » (program_days.execution_mode = 'quick'): a checklist of the day's slots, each
// ticked with its prescription and editable in one tap, saved as an ordinary session (one logged exercise
// per ticked slot) so cadence, adherence and criteria keep counting it. No body weight, no warm-up, no
// target. Pure, unit-tested with `npm test`.
import { countProblem, loadProblem, parseSetNumber } from "../logged-sets.ts";
import { defaultRange } from "../program/default-prescription.ts";
import { doseText, type DoseSet } from "../program/dose-text.ts";
import type { QueueStep } from "./set-queue.ts";

/** What the routine reads of a slot */
export type QuickSlot = {
	id: string;
	movementId: string;
	measure: "reps" | "duration";
	/** Each set is logged once per side, left then right */
	unilateral?: boolean;
	set_prescriptions: DoseSet[];
};

/** What is noted for a slot: one value per set (reps, or seconds for a timed movement) and its load */
export type QuickEntry = {
	sets: {
		/** Reps, or seconds for a timed movement */
		value: number;
		holdSeconds: number | null;
		distanceM: number | null;
	}[];
	/** kg, 0 for a movement without a load */
	weight: number;
};

/** Sets of a slot without prescriptions, as a session runs it */
const DEFAULT_SET_COUNT = 3;

/**
 * The entry a tick records: the prescription, at the low end of each range (what the dose asks for at
 * least). A distance without reps counts one rep.
 */
export function prefilledEntry(slot: QuickSlot): QuickEntry {
	const prescribed: DoseSet[] =
		slot.set_prescriptions.length > 0
			? slot.set_prescriptions
			: Array.from({ length: DEFAULT_SET_COUNT }, () => {
					const range = defaultRange(slot.measure);
					return { rep_min: range.min, rep_max: range.max };
				});
	return {
		weight: 0,
		sets: prescribed.map((set) => ({
			value: set.rep_min ?? set.rep_max ?? (set.distance_m ? 1 : 0),
			holdSeconds: set.hold_seconds ?? null,
			distanceM: set.distance_m ?? null,
		})),
	};
}

/**
 * The routine as the steps of a session: one per exercise, done in one go, without a rest. The key is the
 * slot's id.
 */
export function quickQueue(
	slots: Pick<QuickSlot, "id" | "movementId" | "measure">[],
): QueueStep[] {
	return slots.map((slot) => ({
		key: slot.id,
		kind: "working",
		measure: slot.measure,
		slotId: slot.id,
		movementId: slot.movementId,
		setIndex: 0,
		side: null,
		round: 0,
		restAfterSeconds: 0,
		isLastOfSlot: true,
	}));
}

/** An entry as one line, the way a dose reads: « 2 × 5 tenues de 5 s », « 20 min » */
export function entryText(entry: QuickEntry, measure: QuickSlot["measure"]) {
	const text = doseText(
		entry.sets.map((set) => ({
			rep_min: set.value,
			rep_max: set.value,
			hold_seconds: set.holdSeconds,
			distance_m: set.distanceM,
		})),
		measure,
	);
	return entry.weight > 0
		? `${text} à ${String(entry.weight).replace(".", ",")} kg`
		: text;
}

/** An entry changed by hand: the same value, hold and distance for every set */
export function uniformEntry(input: {
	setCount: number;
	value: number;
	holdSeconds: number | null;
	distanceM: number | null;
	weight: number;
}): QuickEntry {
	return {
		weight: input.weight,
		sets: Array.from({ length: Math.max(1, input.setCount) }, () => ({
			value: input.value,
			holdSeconds: input.holdSeconds,
			distanceM: input.distanceM,
		})),
	};
}

/** An entry as its form shows it: the first set's values stand for every set */
export type EntryForm = {
	setCount: string;
	value: string;
	hold: string;
	distance: string;
	weight: string;
};

const typed = (value: number | null | undefined) =>
	value ? String(value).replace(".", ",") : "";

export function entryForm(entry: QuickEntry): EntryForm {
	const first = entry.sets[0];
	return {
		setCount: String(entry.sets.length),
		value: first ? String(first.value) : "",
		hold: typed(first?.holdSeconds),
		distance: typed(first?.distanceM),
		weight: typed(entry.weight),
	};
}

// « 12,5 » and « 12.5 » are both read; empty is null
const readNumber = (text: string) =>
	text.trim() === "" ? null : parseSetNumber(text);
const isWhole = (value: number, min: number, max: number) =>
	Number.isInteger(value) && value >= min && value <= max;

/** The entry a form says, or its first problem in French. Only the load changed: each set is kept. */
export function readEntryForm(
	form: EntryForm,
	before: QuickEntry,
	movement: { measure: QuickSlot["measure"]; noLoad: boolean },
): { entry: QuickEntry; problem: null } | { entry: null; problem: string } {
	const setCount = readNumber(form.setCount);
	const value = readNumber(form.value);
	const hold = readNumber(form.hold);
	const distance = readNumber(form.distance);
	const weight = movement.noLoad ? 0 : (readNumber(form.weight) ?? 0);
	const refuse = (problem: string) => ({
		entry: null,
		problem: problem.replace(/^./, (c) => c.toUpperCase()),
	});
	if (setCount === null || !isWhole(setCount, 1, 20))
		return refuse("Le nombre de séries est un entier de 1 à 20.");
	if (value === null)
		return refuse(
			movement.measure === "duration"
				? "Indique la durée en secondes."
				: "Indique le nombre de reps.",
		);
	const countIssue = countProblem(value, movement.measure, true);
	if (countIssue) return refuse(countIssue);
	if (hold !== null && !isWhole(hold, 1, 3600))
		return refuse("La tenue est un nombre entier de secondes, de 1 à 3 600.");
	if (distance !== null && !(distance > 0))
		return refuse("La distance est un nombre de mètres positif.");
	const loadIssue = loadProblem(weight);
	if (loadIssue) return refuse(loadIssue);
	const initial = entryForm(before);
	const setsKept =
		form.setCount === initial.setCount &&
		form.value === initial.value &&
		form.hold === initial.hold &&
		form.distance === initial.distance;
	return {
		entry: setsKept
			? { ...before, weight }
			: uniformEntry({
					setCount,
					value,
					holdSeconds: hold,
					distanceM: distance,
					weight,
				}),
		problem: null,
	};
}

/** The sets save_exercise takes for a ticked slot: working sets, with the prescription as target */
export function entrySets(
	slot: QuickSlot,
	entry: QuickEntry,
	completedAt: string,
) {
	const sides = slot.unilateral ? (["left", "right"] as const) : [null];
	return entry.sets.flatMap((set, index) => {
		const prescribed = slot.set_prescriptions[index];
		return sides.map((side) => ({
			weight: entry.weight,
			reps: slot.measure === "duration" ? 0 : set.value,
			duration_seconds: slot.measure === "duration" ? set.value : null,
			hold_seconds: set.holdSeconds,
			distance_m: set.distanceM,
			kind: "working" as const,
			side,
			completed_at: completedAt,
			target_weight: null,
			target_rep_min: prescribed?.rep_min ?? null,
			target_rep_max: prescribed?.rep_max ?? null,
			target_reason: null,
		}));
	});
}

/** The seconds the « Chrono » counts: the hold of a rep, else a timed set's duration; null without one */
export function chronoSeconds(
	entry: QuickEntry,
	measure: QuickSlot["measure"],
) {
	const held = entry.sets.find((set) => set.holdSeconds);
	if (held) return held.holdSeconds;
	const first = entry.sets[0];
	return first && measure === "duration" && first.value > 0
		? first.value
		: null;
}
