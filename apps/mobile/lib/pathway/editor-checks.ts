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
	type CriterionField,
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

/** The numbers of a performance criterion, typed as text */
export const PERFORMANCE_NUMBER_FIELDS = [
	"perf_sets",
	"perf_reps",
	"perf_weight",
	"perf_duration_seconds",
] as const;

export type PerformanceNumberField = (typeof PERFORMANCE_NUMBER_FIELDS)[number];

/** The numbers of a rolling reference and of days in a row, typed as text */
export const ADVANCED_NUMBER_FIELDS = [
	"reference_days",
	"end_threshold",
	"end_count",
] as const;

export type AdvancedNumberField = (typeof ADVANCED_NUMBER_FIELDS)[number];

/** Where a performance number's problem is shown: the sets, the target of the measure, or the rest */
export function performanceField(
	metric: CriterionDraft["perf_metric"],
	field: PerformanceNumberField,
): "perf_sets" | "perf_target" | "perf_condition" {
	if (field === "perf_sets") return "perf_sets";
	const target =
		metric === "duration"
			? "perf_duration_seconds"
			: metric === "weight"
				? "perf_weight"
				: "perf_reps";
	return field === target ? "perf_target" : "perf_condition";
}

/**
 * The criterion with the numbers as typed, cleaned for its kind, or the first number that does not
 * parse. The numbers of a performance criterion are read when they are given.
 */
export function criterionFromTexts(
	draft: CriterionDraft,
	texts: Record<CriterionNumberField, string> &
		Partial<Record<PerformanceNumberField | AdvancedNumberField, string>>,
): CriterionDraft | FieldIssue<CriterionField> {
	const values: Partial<
		Record<
			CriterionNumberField | PerformanceNumberField | AdvancedNumberField,
			number | null
		>
	> = {};
	for (const field of CRITERION_NUMBER_FIELDS) {
		const value = parseNumberInput(texts[field]);
		if (value === "invalid") {
			return { field, message: "Ce nombre n’est pas valide." };
		}
		values[field] = value;
	}
	for (const field of PERFORMANCE_NUMBER_FIELDS) {
		const text = texts[field];
		if (text === undefined) continue;
		const value = parseNumberInput(text);
		if (value === "invalid") {
			return {
				field: performanceField(draft.perf_metric, field),
				message: "Ce nombre n’est pas valide.",
			};
		}
		values[field] = value;
	}
	for (const field of ADVANCED_NUMBER_FIELDS) {
		const text = texts[field];
		if (text === undefined) continue;
		const value = parseNumberInput(text);
		if (value === "invalid") {
			return {
				field: field === "reference_days" ? "reference_days" : "end",
				message: "Ce nombre n’est pas valide.",
			};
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

export type PathwayField =
	| "name"
	| "baseline"
	| `stage:${string}`
	/** The watch rules of every stage */
	| "watch";

/**
 * The episodes left with nothing to read once the watch rules they listed were deleted: the stage of
 * each (null: a watch rule of every stage) and the problem
 */
export function episodeIssues(
	doc: Pick<PathwayDocument, "stages" | "watch">,
): { stageId: string | null; message: string }[] {
	const rules = new Set(
		[...doc.watch, ...doc.stages.flatMap((stage) => stage.criteria)]
			.filter((c) => c.role === "watch" && c.kind === "indicator")
			.map((c) => c.id),
	);
	const located = [
		...doc.stages.flatMap((stage) =>
			stage.criteria.map((c) => ({ c, stageId: stage.id as string | null })),
		),
		...doc.watch.map((c) => ({ c, stageId: null })),
	];
	return located
		.filter(
			({ c }) =>
				c.kind === "episode" &&
				!c.indicator_id &&
				!(c.episode_rule_ids ?? []).some((id) => rules.has(id)),
		)
		.map(({ stageId }) => ({
			stageId,
			message:
				"Un épisode ne lit plus aucun point de vigilance : garde-en un, ou supprime cet épisode.",
		}));
}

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
	for (const problem of episodeIssues(doc)) {
		issues.push({
			field: problem.stageId === null ? "watch" : `stage:${problem.stageId}`,
			message: problem.message,
		});
	}
	const usesBaseline = [
		...doc.watch,
		...doc.stages.flatMap((stage) => stage.criteria),
	].some(
		(c) =>
			c.reference === "baseline" &&
			(!c.reference_days || c.reference_cap_plus !== null),
	);
	if (doc.baseline_from === null && usesBaseline) {
		issues.push({
			field: "baseline",
			message:
				"Un critère se compare à la période de référence : garde-la, ou change ce critère d’abord.",
		});
	}
	return issues;
}
