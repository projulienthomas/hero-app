// The checks of a slot's settings form before save_slot: the rest, each set's range, rest and load
// step, and the finisher. Each problem is tied to the field it concerns so the form can show it there.
// Pure, unit-tested with `npm test`.
import { parseOptional, type FieldIssue } from "../form.ts";

/** The fields a problem can point at: `set:<index>` for one set of the list */
export type SlotFormField =
	| "rest"
	| `set:${number}`
	| "finisher"
	| "finisher-movement";

/** What the checks read of the form: the texts as typed */
export type SlotFormInput = {
	restSeconds: string;
	finisherKind: string | null;
	finisherCount: string;
	finisherLoadStep: string;
	finisherRestSeconds: string;
	finisherMovementId: string | null;
	sets: {
		repMin: string;
		repMax: string;
		loadRule: string;
		loadValue: string;
		restSeconds: string;
	}[];
};

/** A set as save_slot takes it: the first one has no load rule, "same" has no value */
export function parsedSet<S extends SlotFormInput["sets"][number]>(
	set: S,
	index: number,
) {
	return {
		repMin: parseOptional(set.repMin),
		repMax: parseOptional(set.repMax),
		loadRule: index === 0 ? ("none" as const) : (set.loadRule as S["loadRule"]),
		loadValue:
			index === 0 || set.loadRule === "same"
				? null
				: parseOptional(set.loadValue),
		restSeconds: parseOptional(set.restSeconds),
	};
}

const isWholeOrEmpty = (n: number | null) =>
	n === null || (Number.isInteger(n) && n >= 0);

/** Every problem of the form, in the order of the screen; empty when it can be saved */
export function slotFormIssues(
	form: SlotFormInput,
): FieldIssue<SlotFormField>[] {
	const issues: FieldIssue<SlotFormField>[] = [];
	form.sets.forEach((set, index) => {
		const parsed = parsedSet(set, index);
		const field: SlotFormField = `set:${index}`;
		if (
			![parsed.repMin, parsed.repMax, parsed.restSeconds].every(isWholeOrEmpty)
		) {
			issues.push({
				field,
				message: "Les reps et le repos sont des nombres entiers positifs.",
			});
		} else if (parsed.loadValue !== null && Number.isNaN(parsed.loadValue)) {
			issues.push({ field, message: "La charge doit être un nombre." });
		} else if (
			parsed.repMin !== null &&
			parsed.repMax !== null &&
			parsed.repMax < parsed.repMin
		) {
			issues.push({
				field,
				message: "Le maximum ne peut pas être sous le minimum.",
			});
		}
	});
	if (!isWholeOrEmpty(parseOptional(form.restSeconds))) {
		issues.push({
			field: "rest",
			message: "Le repos est un nombre entier de secondes.",
		});
	}
	const finisherNumbers = [
		form.finisherCount,
		form.finisherLoadStep,
		form.finisherRestSeconds,
	].map(parseOptional);
	if (
		form.finisherKind &&
		finisherNumbers.some((n) => n !== null && (Number.isNaN(n) || n < 0))
	) {
		issues.push({
			field: "finisher",
			message: "Les nombres du finisher doivent être positifs.",
		});
	}
	if (form.finisherKind === "switch" && !form.finisherMovementId) {
		issues.push({
			field: "finisher-movement",
			message: "Choisis l’exercice sur lequel enchaîner.",
		});
	}
	return issues;
}
