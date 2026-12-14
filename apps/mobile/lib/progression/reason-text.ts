// The sentences that say why a target goes up or stagnates, the same on every screen that shows a
// target (the guided session, logging an exercise). Pure, unit-tested with `npm test`.
import type { ProgressionRule, TargetReason } from "./engine.ts";

/**
 * Three sessions without progress: a lighter load (deload), or the same target where a lighter one
 * makes no sense (stalled). A timed movement holds the bottom of its range, others aim for it. Null for
 * any other reason.
 */
export function stagnationSentence(
	reason: TargetReason | null | undefined,
	measure: "reps" | "duration",
): string | null {
	if (reason === "deload")
		return "Trois séances sans progresser : on allège pour repartir.";
	if (reason === "stalled")
		return measure === "duration"
			? "Trois séances sans progresser : même objectif, tiens au moins le bas de la fourchette."
			: "Trois séances sans progresser : même objectif, vise au moins le bas de la fourchette.";
	return null;
}

/** Why a target goes up, by the slot's progression rule */
export function increaseSentence(rule: ProgressionRule | null): string {
	switch (rule) {
		case "all_sets":
			// every set reached the upper half of its range, not necessarily the top
			return "Toutes tes séries étaient dans le haut de la fourchette la dernière fois : la charge monte.";
		case "duration":
			return "Chaque série a tenu sa durée la dernière fois : la durée monte.";
		case "volume_then_load":
			return "Toutes tes séries étaient en haut de la fourchette la dernière fois : la charge monte et les reps repartent du bas.";
		default:
			return "Tu as atteint le haut de la fourchette la dernière fois : la charge monte.";
	}
}
