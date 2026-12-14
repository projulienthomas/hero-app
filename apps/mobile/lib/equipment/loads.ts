// The loads a place allows (ADR-0013): a target on dumbbells is the closest dumbbell of the place, a
// target on elastic bands is a level that moves one at a time. A variant's own load starts a movement
// never done. Pure, unit-tested with `npm test`.
import type { SetTarget } from "../progression/engine.ts";
import { BANDS, bandLevel, DUMBBELL, nearestDumbbell, type Place } from "./places.ts";

export type FitInput = {
	targets: SetTarget[];
	/** movements.equipment of the movement done */
	equipment: string | null;
	place: Place | null;
	/** What was lifted last time on each set, in order (a band level for bands) */
	lastWeights: (number | null)[];
	/** The variant's own load, for a movement without any history */
	startLoad?: number | null;
};

/** The targets as the place's equipment allows them; without a place, only the variant's start load */
export function fitTargets(input: FitInput): SetTarget[] {
	return input.targets.map((target, i) => {
		let weight = target.weight;
		if (
			weight === null &&
			target.reason === "calibration" &&
			input.startLoad != null
		)
			weight = input.startLoad;
		if (input.place && weight !== null) {
			if (input.equipment === DUMBBELL && input.place.dumbbell_min_kg)
				weight = nearestDumbbell(weight, input.place);
			else if (input.equipment === BANDS && input.place.band_levels)
				weight = bandLevel(
					weight,
					input.lastWeights[i] ?? input.lastWeights.at(-1) ?? null,
					input.place.band_levels,
				);
		}
		return weight === target.weight ? target : { ...target, weight };
	});
}

/** A band level is said as a level, not in kg */
export function isBandLevel(
	equipment: string | null,
	place: Pick<Place, "band_levels"> | null,
) {
	return equipment === BANDS && Boolean(place?.band_levels);
}
