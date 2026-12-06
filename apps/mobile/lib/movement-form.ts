// The checks of a user's own movement form (name, load step) before it is written. Pure,
// unit-tested with `npm test`.
import { parseOptional, type FieldIssue } from "./form.ts";

export type MovementFormField = "name" | "increment";

export type MovementFormInput = {
	name: string;
	loadType: string;
	increment: string;
};

/**
 * Every problem of the form, in the order of the screen. A movement without a load has no load step:
 * its field is hidden and what it holds is not saved, so it is not checked.
 */
export function movementFormIssues(
	form: MovementFormInput,
): FieldIssue<MovementFormField>[] {
	const issues: FieldIssue<MovementFormField>[] = [];
	if (form.name.trim() === "") {
		issues.push({
			field: "name",
			message: "Le nom de l’exercice est obligatoire.",
		});
	}
	const increment = parseOptional(form.increment);
	if (
		form.loadType !== "none" &&
		increment !== null &&
		(Number.isNaN(increment) || increment <= 0)
	) {
		issues.push({
			field: "increment",
			message: "L’incrément doit être un nombre positif.",
		});
	}
	return issues;
}
