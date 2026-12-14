// Places and their equipment (ADR-0013): where the user trains, what they have there, and the loads
// that equipment allows. Pure, unit-tested with `npm test`.
import { EQUIPMENT_LABELS } from "../movement-library.ts";

/** A place as these modules read it (a `places` row fits) */
export type Place = {
	id: string;
	name: string;
	/** Keys of movements.equipment available here */
	equipment: string[];
	/** How many levels of elastic bands; null: not said */
	band_levels: number | null;
	/** The lightest dumbbell, in kg */
	dumbbell_min_kg: number | null;
	/** The step between two dumbbells, in kg */
	dumbbell_step_kg: number | null;
};

/** A movement done with nothing: possible anywhere */
export const BODY_ONLY = "body only";
export const DUMBBELL = "dumbbell";
export const BANDS = "bands";

/** The equipment a place can tick, in the library's order, without « Poids du corps » */
export const EQUIPMENT_KEYS = Object.keys(EQUIPMENT_LABELS).filter(
	(key) => key !== BODY_ONLY,
);

/** The movement needs something: a movement without equipment or done with the body only does not */
export function needsEquipment(equipment: string | null | undefined) {
	return Boolean(equipment) && equipment !== BODY_ONLY;
}

/** The movement can be done at the place */
export function availableAt(
	equipment: string | null | undefined,
	place: Pick<Place, "equipment">,
) {
	return !needsEquipment(equipment) || place.equipment.includes(equipment!);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The dumbbell closest to a load: the lightest plus a whole number of steps. A tie goes to the lighter
 * one; below the lightest, the lightest. null without a load or without the place's dumbbells.
 */
export function nearestDumbbell(
	weight: number | null,
	place: Pick<Place, "dumbbell_min_kg" | "dumbbell_step_kg">,
): number | null {
	if (weight === null || !place.dumbbell_min_kg) return null;
	const min = place.dumbbell_min_kg;
	const step = place.dumbbell_step_kg;
	if (!step || weight <= min) return round2(min);
	const steps = (weight - min) / step;
	// 1e-9: a load already on a dumbbell stays there despite floating point
	const lower = Math.floor(steps + 1e-9);
	const pick = steps - lower > 0.5 + 1e-9 ? lower + 1 : lower;
	return round2(min + pick * step);
}

/**
 * The band level a target asks for: one level up when the engine raises the load, one down when it
 * lowers it, else the level done last time; between 1 and the place's levels. Without a last level, the
 * proposed one, kept in range. A level is a whole number.
 */
export function bandLevel(
	proposed: number | null,
	last: number | null,
	levels: number,
): number | null {
	const clamp = (level: number) =>
		Math.min(levels, Math.max(1, Math.round(level)));
	if (last === null || last <= 0) return proposed === null ? null : clamp(proposed);
	if (proposed === null) return clamp(last);
	if (proposed > last) return clamp(last + 1);
	if (proposed < last) return clamp(last - 1);
	return clamp(last);
}

/** A form of a place as typed: a number typed wrong is NaN (lib/form.ts, parseOptional) */
export type PlaceDraft = {
	name: string;
	equipment: string[];
	bandLevels: number | null;
	dumbbellMinKg: number | null;
	dumbbellStepKg: number | null;
};

/** The problems of a place form, tied to their field; empty when it can be saved */
export function placeProblems(
	draft: PlaceDraft,
	otherNames: string[],
): Partial<Record<keyof PlaceDraft, string>> {
	const problems: Partial<Record<keyof PlaceDraft, string>> = {};
	const name = draft.name.trim();
	if (!name) problems.name = "Donne un nom au lieu.";
	else if (name.length > 40) problems.name = "40 caractères au plus.";
	else if (
		otherNames.some((other) => other.trim().toLowerCase() === name.toLowerCase())
	)
		problems.name = "Un autre lieu porte déjà ce nom.";
	if (
		draft.bandLevels !== null &&
		(!Number.isInteger(draft.bandLevels) ||
			draft.bandLevels < 1 ||
			draft.bandLevels > 20)
	)
		problems.bandLevels = "Un nombre entier de 1 à 20.";
	if (
		draft.dumbbellMinKg !== null &&
		!(draft.dumbbellMinKg > 0 && draft.dumbbellMinKg <= 200)
	)
		problems.dumbbellMinKg = "Entre 0 et 200 kg.";
	if (
		draft.dumbbellStepKg !== null &&
		!(draft.dumbbellStepKg > 0 && draft.dumbbellStepKg <= 50)
	)
		problems.dumbbellStepKg = "Entre 0 et 50 kg.";
	return problems;
}

/** A place's equipment in one line, in the library's order: « Haltères · Élastiques » */
export function equipmentLine(place: Pick<Place, "equipment">) {
	const labels = EQUIPMENT_KEYS.filter((key) =>
		place.equipment.includes(key),
	).map((key) => EQUIPMENT_LABELS[key]);
	return labels.length > 0 ? labels.join(" · ") : "Poids du corps seulement";
}
