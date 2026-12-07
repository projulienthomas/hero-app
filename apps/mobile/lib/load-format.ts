// How a logged load reads on the screens that list sets (a logged exercise, a movement's history, the
// statistics, the guided session): "67,5 kg" with a decimal comma, "PDC" for a body weight set done without extra load, and
// nothing for a movement done without a load. Pure, unit-tested with `npm test`.
import { formatNumber } from "./journal/values.ts";

/** The load types where 0 kg means the lifter's body weight alone */
const BODY_WEIGHT_LOADS = new Set(["bodyweight_plus", "assisted"]);

/** A load as it reads: "67,5 kg", "PDC", or null when the movement has no load */
export function loadLabel(weight: number, loadType: string): string | null {
	if (loadType === "none") return null;
	if (weight === 0 && BODY_WEIGHT_LOADS.has(loadType)) return "PDC";
	return `${formatNumber(weight)} kg`;
}

/**
 * One set as it reads in a list, the way the guided session writes it: "62,5×8", "PDC×8", "45 s",
 * "5 kg · 30 s", and "10 reps" for a movement done without a load
 */
export function setLabel(
	set: { weight: number; count: number },
	movement: { load_type: string; measure: string },
): string {
	const load = loadLabel(set.weight, movement.load_type);
	if (movement.measure === "duration") {
		// A timed set without added load reads as its seconds alone
		return load && set.weight > 0
			? `${load} · ${set.count} s`
			: `${set.count} s`;
	}
	if (!load) return `${set.count} reps`;
	return `${load === "PDC" ? load : formatNumber(set.weight)}×${set.count}`;
}

/**
 * A set's target as the guided session announces it: "62,5 kg × 6-8", "PDC × 8", "5 kg · 30 s", or the
 * reps or seconds alone ("8-12 reps") when there is no load target; null when there is nothing to say
 */
export function targetLabel(
	target: {
		weight: number | null;
		repMin: number | null;
		repMax: number | null;
	},
	movement: { load_type: string; measure: string },
): string | null {
	const unit = movement.measure === "duration" ? "s" : "reps";
	const reps =
		target.repMin === null || target.repMax === null
			? null
			: target.repMin === target.repMax
				? `${target.repMin}`
				: `${target.repMin}-${target.repMax}`;
	const load =
		target.weight === null
			? null
			: loadLabel(target.weight, movement.load_type);
	if (!load) return reps ? `${reps} ${unit}` : null;
	if (unit === "s") return reps ? `${load} · ${reps} s` : load;
	return reps ? `${load} × ${reps}` : load;
}
