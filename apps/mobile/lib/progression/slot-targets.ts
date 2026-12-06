import { hasNoLoad, type Movement, type Slot } from "@/lib/queries/types";

import {
	computeTargets,
	DEFAULT_INCREMENT,
	performedSets,
	type SetTarget,
} from "./engine";

export const DEFAULT_SET_COUNT = 3;

// Targets of the slot from the last performance; without a slot (or a slot without set prescriptions),
// the last loads are repeated
export function targetsFor(
	slot: Slot | null,
	movement: Movement,
	lastSets: { weight: number; reps: number }[],
): SetTarget[] {
	if (slot && slot.set_prescriptions.length > 0) {
		return computeTargets({
			prescriptions: slot.set_prescriptions.map((p) => ({
				position: p.position,
				repMin: p.rep_min,
				repMax: p.rep_max,
				loadRule: p.load_rule,
				loadValue: p.load_value,
			})),
			progressionRule: slot.progression_rule,
			lastSets,
			increment: movement.increment_kg ?? DEFAULT_INCREMENT,
			noLoad: hasNoLoad(movement),
		});
	}
	const performed = performedSets(lastSets);
	const count = Math.max(performed.length, DEFAULT_SET_COUNT);
	return Array.from({ length: count }, (_, i) => ({
		position: i + 1,
		// A set beyond the last performance starts at its last load: calibration is only before the first
		weight: hasNoLoad(movement)
			? null
			: ((performed[i] ?? performed.at(-1))?.weight ?? null),
		repMin: null,
		repMax: null,
		reason: performed[i]
			? "repeat"
			: performed.length > 0
				? "derived"
				: "calibration",
	}));
}
