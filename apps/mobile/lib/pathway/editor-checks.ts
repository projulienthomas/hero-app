// The checks the pathway, stage and criterion editors make before keeping or saving, each problem
// tied to the field it concerns so the form shows it there. The rules themselves (lengths, the
// database's shapes) are in document.ts. Pure, unit-tested with `npm test`.
import type { FieldIssue } from "../form.ts";
import { parseNumberInput } from "../journal/values.ts";
import {
	cleanCriterion,
	NAME_MAX,
	stageIssue,
	type CriterionDraft,
	type PathwayDocument,
} from "./document.ts";

/** The numbers of the criterion form, typed as text */
export const CRITERION_NUMBER_FIELDS = [
	"threshold",
	"window_days",
	"min_entries",
	"count_min",
	"count_max",
] as const;

export type CriterionNumberField = (typeof CRITERION_NUMBER_FIELDS)[number];

/**
 * The criterion with the numbers as typed, cleaned for its kind, or the first number that does not
 * parse.
 */
export function criterionFromTexts(
	draft: CriterionDraft,
	texts: Record<CriterionNumberField, string>,
): CriterionDraft | FieldIssue<CriterionNumberField> {
	const values: Partial<Record<CriterionNumberField, number | null>> = {};
	for (const field of CRITERION_NUMBER_FIELDS) {
		const value = parseNumberInput(texts[field]);
		if (value === "invalid") {
			return { field, message: "Ce nombre n’est pas valide." };
		}
		values[field] = value;
	}
	return cleanCriterion({ ...draft, ...values });
}

/** The indicative length of a stage, typed as text: a whole number of days from 1 to 730, or empty */
export function expectedDaysOf(
	text: string,
): { ok: true; days: number | null } | { ok: false; message: string } {
	const days = parseNumberInput(text);
	if (
		days === "invalid" ||
		(days !== null && (!Number.isInteger(days) || days < 1 || days > 730))
	) {
		return { ok: false, message: "La durée indicative va de 1 à 730 jours." };
	}
	return { ok: true, days };
}

export type PathwayField = "name" | "baseline" | `stage:${string}`;

/** Every problem of a pathway's form, in the order of the screen; empty when it can be saved */
export function pathwayIssues(
	doc: PathwayDocument,
): FieldIssue<PathwayField>[] {
	const issues: FieldIssue<PathwayField>[] = [];
	const name = doc.name.trim();
	if (name === "" || name.length > NAME_MAX) {
		issues.push({
			field: "name",
			message: `Le nom fait de 1 à ${NAME_MAX} caractères.`,
		});
	}
	const seen = new Set<string>();
	for (const stage of doc.stages) {
		const field: PathwayField = `stage:${stage.id}`;
		const key = stage.name.trim().toLowerCase();
		const problem = stageIssue(stage);
		if (seen.has(key)) {
			issues.push({ field, message: "Deux étapes portent le même nom." });
		} else if (problem) {
			issues.push({ field, message: problem.message });
		}
		seen.add(key);
	}
	const usesBaseline = [
		...doc.watch,
		...doc.stages.flatMap((stage) => stage.criteria),
	].some((c) => c.reference === "baseline");
	if (doc.baseline_from === null && usesBaseline) {
		issues.push({
			field: "baseline",
			message:
				"Un critère se compare à la période de référence : garde-la, ou change ce critère d’abord.",
		});
	}
	return issues;
}
