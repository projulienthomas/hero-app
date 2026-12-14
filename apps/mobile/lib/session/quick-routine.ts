// The « Routine express » (program_days.execution_mode = 'quick'): a checklist of the day's slots, each
// ticked with its prescription and editable in one tap, saved as an ordinary session (one logged exercise
// per ticked slot) so cadence, adherence and criteria keep counting it. No body weight, no warm-up, no
// target. Pure, unit-tested with `npm test`.
import { defaultRange } from "../program/default-prescription.ts";
import { doseText, type DoseSet } from "../program/dose-text.ts";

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
