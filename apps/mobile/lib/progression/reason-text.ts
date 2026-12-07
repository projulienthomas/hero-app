// The sentence that says why a target stagnates, the same on every screen that shows a target (the
// guided session, logging an exercise). Pure, unit-tested with `npm test`.
import type { TargetReason } from "./engine.ts";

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
