// The form of a goal (ADR-0011): what the user types, checked field by field, and the row it saves.
// Numbers are typed as text ("12,5" is read as 12.5). Pure, unit-tested with `npm test`.
import { parseOptional } from "../form.ts";
import type {
	CriterionAggregate,
	CriterionComparator,
	DayKey,
	SessionMeasure,
} from "../pathway/model.ts";
import {
	configOf,
	NOTE_MAX,
	parseTarget,
	TITLE_MAX,
	WINDOW_MAX,
	type GoalHorizon,
	type GoalTarget,
	type GoalTargetKind,
} from "./target.ts";

export type GoalDraft = {
	horizon: GoalHorizon;
	title: string;
	note: string;
	targetDate: DayKey | null;
	kind: GoalTargetKind;
	// indicator
	indicatorId: string | null;
	aggregate: CriterionAggregate;
	comparator: CriterionComparator;
	threshold: string;
	minEntries: string;
	// indicator (matching_days) and sessions
	countMin: string;
	windowDays: string;
	// sessions
	sessionMeasure: SessionMeasure;
	programDayId: string | null;
	// stage
	pathwayId: string | null;
	stageId: string | null;
};

export type GoalField =
	| "title"
	| "note"
	| "indicator"
	| "threshold"
	| "minEntries"
	| "countMin"
	| "windowDays"
	| "stage";

export type GoalValues = {
	horizon: GoalHorizon;
	title: string;
	note: string | null;
	target_date: DayKey | null;
	target_kind: GoalTargetKind;
	target_config: Record<string, unknown>;
};

export function emptyGoalDraft(horizon: GoalHorizon = "short"): GoalDraft {
	return {
		horizon,
		title: "",
		note: "",
		targetDate: null,
		kind: "manual",
		indicatorId: null,
		aggregate: "average",
		comparator: "lte",
		threshold: "",
		minEntries: "",
		countMin: "",
		windowDays: "",
		sessionMeasure: "sessions",
		programDayId: null,
		pathwayId: null,
		stageId: null,
	};
}

const numberText = (value: number | null | undefined) =>
	value === null || value === undefined ? "" : String(value).replace(".", ",");

/** The form of a saved goal */
export function draftFromGoal(goal: {
	horizon: GoalHorizon;
	title: string;
	note: string | null;
	target_date: DayKey | null;
	target_kind: GoalTargetKind;
	target_config: unknown;
}): GoalDraft {
	const draft: GoalDraft = {
		...emptyGoalDraft(goal.horizon),
		title: goal.title,
		note: goal.note ?? "",
		targetDate: goal.target_date,
		kind: goal.target_kind,
	};
	const target = parseTarget(goal.target_kind, goal.target_config);
	if (target?.kind === "indicator") {
		const c = target.config;
		return {
			...draft,
			indicatorId: c.indicator_id,
			aggregate: c.aggregate,
			comparator: c.comparator,
			threshold: numberText(c.threshold),
			minEntries: numberText(c.min_entries),
			countMin: numberText(c.count_min),
			windowDays: numberText(c.window_days),
		};
	}
	if (target?.kind === "sessions") {
		const c = target.config;
		return {
			...draft,
			sessionMeasure: c.session_measure,
			countMin: numberText(
				c.session_measure === "adherence" ? c.threshold : c.count_min,
			),
			windowDays: numberText(c.window_days),
			programDayId: c.program_day_id ?? null,
		};
	}
	if (target?.kind === "stage") {
		return {
			...draft,
			pathwayId: target.config.pathway_id,
			stageId: target.config.stage_id,
		};
	}
	return draft;
}

type Checked =
	| { ok: true; values: GoalValues }
	| { ok: false; field: GoalField; message: string };

const isWhole = (value: number) => Number.isInteger(value);

function wholeNumber(
	text: string,
	field: GoalField,
	min: number,
	max: number,
	required: boolean,
):
	| { ok: true; value: number | null }
	| { ok: false; field: GoalField; message: string } {
	const value = parseOptional(text);
	if (value === null) {
		return required
			? { ok: false, field, message: "Renseigne ce nombre." }
			: { ok: true, value: null };
	}
	if (Number.isNaN(value) || !isWhole(value) || value < min || value > max) {
		return {
			ok: false,
			field,
			message: `Un nombre entier de ${min} à ${max}.`,
		};
	}
	return { ok: true, value };
}

function percent(
	text: string,
	field: GoalField,
):
	| { ok: true; value: number }
	| { ok: false; field: GoalField; message: string } {
	const value = parseOptional(text);
	if (value === null) {
		return { ok: false, field, message: "Renseigne ce nombre." };
	}
	if (Number.isNaN(value) || value <= 0 || value > 100) {
		return { ok: false, field, message: "Un pourcentage de 0 à 100." };
	}
	return { ok: true, value };
}

function targetOf(
	draft: GoalDraft,
):
	| { ok: true; target: GoalTarget }
	| { ok: false; field: GoalField; message: string } {
	switch (draft.kind) {
		case "manual":
		case "performance":
			return { ok: true, target: { kind: draft.kind } };
		case "indicator": {
			if (!draft.indicatorId) {
				return {
					ok: false,
					field: "indicator",
					message: "Choisis un indicateur.",
				};
			}
			const threshold = parseOptional(draft.threshold);
			if (threshold === null || Number.isNaN(threshold)) {
				return {
					ok: false,
					field: "threshold",
					message: "Renseigne le seuil.",
				};
			}
			const window = wholeNumber(
				draft.windowDays,
				"windowDays",
				1,
				WINDOW_MAX,
				true,
			);
			if (!window.ok) return window;
			const matching = draft.aggregate === "matching_days";
			const count = wholeNumber(
				draft.countMin,
				"countMin",
				1,
				window.value ?? WINDOW_MAX,
				matching,
			);
			if (!count.ok) return count;
			const entries = wholeNumber(
				draft.minEntries,
				"minEntries",
				1,
				window.value ?? WINDOW_MAX,
				false,
			);
			if (!entries.ok) return entries;
			return {
				ok: true,
				target: {
					kind: "indicator",
					config: {
						indicator_id: draft.indicatorId,
						aggregate: draft.aggregate,
						comparator: draft.comparator,
						threshold,
						window_days: window.value as number,
						// A day counts once it is noted: by default, as many values as days asked for
						min_entries:
							entries.value ?? (matching ? (count.value as number) : 1),
						...(matching ? { count_min: count.value } : {}),
					},
				},
			};
		}
		case "sessions": {
			const adherence = draft.sessionMeasure === "adherence";
			// Adherence is a percentage: 75,5 is fine; a count of sessions is whole
			const count = adherence
				? percent(draft.countMin, "countMin")
				: wholeNumber(draft.countMin, "countMin", 1, 10000, true);
			if (!count.ok) return count;
			const window = wholeNumber(
				draft.windowDays,
				"windowDays",
				1,
				WINDOW_MAX,
				false,
			);
			if (!window.ok) return window;
			return {
				ok: true,
				target: {
					kind: "sessions",
					config: {
						session_measure: draft.sessionMeasure,
						...(adherence
							? { threshold: count.value }
							: { count_min: count.value }),
						window_days: window.value,
						program_day_id: draft.programDayId,
					},
				},
			};
		}
		case "stage":
			if (!draft.pathwayId || !draft.stageId) {
				return {
					ok: false,
					field: "stage",
					message: "Choisis un parcours et une étape.",
				};
			}
			return {
				ok: true,
				target: {
					kind: "stage",
					config: { pathway_id: draft.pathwayId, stage_id: draft.stageId },
				},
			};
	}
}

/** The row a draft saves, or the first problem with the field it concerns */
export function validateGoalDraft(draft: GoalDraft): Checked {
	const title = draft.title.trim();
	if (title.length === 0) {
		return {
			ok: false,
			field: "title",
			message: "Donne un titre à l’objectif.",
		};
	}
	if (title.length > TITLE_MAX) {
		return {
			ok: false,
			field: "title",
			message: `${TITLE_MAX} caractères au plus.`,
		};
	}
	if (draft.note.length > NOTE_MAX) {
		return {
			ok: false,
			field: "note",
			message: `${NOTE_MAX} caractères au plus.`,
		};
	}
	const target = targetOf(draft);
	if (!target.ok) return target;
	const note = draft.note.trim();
	return {
		ok: true,
		values: {
			horizon: draft.horizon,
			title,
			note: note === "" ? null : note,
			target_date: draft.targetDate,
			target_kind: draft.kind,
			target_config: configOf(target.target),
		},
	};
}
