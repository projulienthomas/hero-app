// A slot's dose as one short line, readable at a glance: « 3 × 8–12 », « 2 × 5 tenues de 5 s », « 1 min »,
// « 3–5 min », « 2 × 20 m ». Used by the program, the stage screen, the guided session and the « Routine
// express ». The words are the user's prescription, never advice (docs/PRODUCT.md, principle 7).
// Pure, unit-tested with `npm test`.
import { defaultRange, type Measure } from "./default-prescription.ts";

/** What the dose reads of a set prescription */
export type DoseSet = {
	rep_min: number | null;
	rep_max: number | null;
	/** Hold of each rep, in seconds */
	hold_seconds?: number | null;
	/** A distance in meters, instead of the reps */
	distance_m?: number | null;
	/** Free text shown instead of a range (an imported « AMRAP ») */
	label?: string | null;
};

/** Sets of a slot without prescriptions, as a session runs it (lib/progression/slot-targets.ts) */
const DEFAULT_SET_COUNT = 3;

const plain = (n: number) => String(n).replace(".", ",");

/** Seconds as they read: « 45 s », « 1 min », « 1 min 30 s », « 20 min » */
export function durationText(seconds: number): string {
	if (seconds < 60) return `${plain(seconds)} s`;
	const minutes = Math.floor(seconds / 60);
	const rest = Math.round(seconds - minutes * 60);
	return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** A range of seconds: « 30–45 s », « 3–5 min », « 45 s–1 min 30 s » */
function durationRangeText(min: number, max: number): string {
	if (min === max) return durationText(min);
	if (max < 60) return `${plain(min)}–${plain(max)} s`;
	if (min % 60 === 0 && max % 60 === 0) return `${min / 60}–${max / 60} min`;
	return `${durationText(min)}–${durationText(max)}`;
}

/** Meters as they read: « 20 m », « 1,5 km » */
export function distanceText(meters: number): string {
	return meters >= 1000 && meters % 100 === 0
		? `${plain(meters / 1000)} km`
		: `${plain(meters)} m`;
}

/** One set's dose without its count: « 8–12 », « 5 tenues de 5 s », « 1 min », « 20 m » */
export function setDoseText(set: DoseSet, measure: Measure): string {
	if (set.distance_m) return distanceText(set.distance_m);
	const min = set.rep_min ?? set.rep_max;
	const max = set.rep_max ?? set.rep_min;
	if (min === null || max === null) return set.label?.trim() ?? "";
	if (measure === "duration") return durationRangeText(min, max);
	const reps = min === max ? plain(min) : `${plain(min)}–${plain(max)}`;
	if (set.hold_seconds) {
		const word = min === max && max === 1 ? "tenue" : "tenues";
		return `${reps} ${word} de ${durationText(set.hold_seconds)}`;
	}
	return reps;
}

/**
 * The dose of a slot: identical sets in a row are counted (« 2 × 8–12 + 1 × 6–8 »); a single set has no
 * count (« 1 min »). Without prescriptions, the default a session runs: 3 sets of 8-12 or 30-45 s.
 */
export function doseText(
	sets: DoseSet[],
	measure: Measure,
	options: { unilateral?: boolean } = {},
): string {
	const prescribed =
		sets.length > 0
			? sets
			: Array.from({ length: DEFAULT_SET_COUNT }, () => {
					const range = defaultRange(measure);
					return { rep_min: range.min, rep_max: range.max };
				});
	const groups: { text: string; count: number }[] = [];
	for (const set of prescribed) {
		const text = setDoseText(set, measure);
		const previous = groups.at(-1);
		if (previous && previous.text === text) previous.count += 1;
		else groups.push({ text, count: 1 });
	}
	const line = groups
		.map((group) => {
			if (group.text === "")
				return `${group.count} série${group.count > 1 ? "s" : ""}`;
			return groups.length === 1 && group.count === 1
				? group.text
				: `${group.count} × ${group.text}`;
		})
		.join(" + ");
	return options.unilateral ? `${line} par côté` : line;
}

/** What the full line of a slot reads besides its sets */
export type DoseSlot = {
	set_prescriptions: DoseSet[];
	effort_cap?: number | null;
	rest_seconds?: number | null;
};

/**
 * A slot's dose with its effort cap and rest: « 2 × 5 tenues de 5 s · effort ≤ 4/10 », « 3 × 8–12 ·
 * repos 1 min 30 s ». `rest`: false leaves the rest out (a routine without rests).
 */
export function slotDoseLine(
	slot: DoseSlot,
	measure: Measure,
	options: { unilateral?: boolean; rest?: boolean } = {},
): string {
	const parts = [
		doseText(slot.set_prescriptions, measure, {
			unilateral: options.unilateral,
		}),
	];
	if (slot.effort_cap !== null && slot.effort_cap !== undefined)
		parts.push(`effort ≤ ${plain(slot.effort_cap)}/10`);
	if (options.rest !== false && slot.rest_seconds)
		parts.push(`repos ${durationText(slot.rest_seconds)}`);
	return parts.join(" · ");
}
