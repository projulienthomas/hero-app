// The document save_pathway takes (a transport, like the slots of save_program_day): a pathway with
// its stages, their program days, groups and criteria, each with the id the app generated so that
// sending it twice changes nothing. The editors build it from what is saved, change it, and send it
// whole. Also the checks the form makes before sending, mirroring the database's constraints. Pure,
// unit-tested with `npm test`.
import type {
	Criterion,
	CriterionAggregate,
	CriterionComparator,
	CriterionGroup,
	CriterionKind,
	CriterionRole,
	DayKey,
	PerformanceMetric,
	ReferenceMode,
	ReferenceStat,
	SessionMeasure,
} from "./model.ts";

export type CriterionDraft = {
	id: string;
	group_id: string | null;
	role: CriterionRole;
	kind: CriterionKind;
	label: string | null;
	indicator_id: string | null;
	aggregate: CriterionAggregate | null;
	comparator: CriterionComparator | null;
	threshold: number | null;
	reference: "value" | "baseline";
	window_days: number | null;
	count_min: number | null;
	count_max: number | null;
	min_entries: number | null;
	program_day_id: string | null;
	session_measure: SessionMeasure | null;
	watch_action: "alert" | "retreat" | null;
	reference_mode: ReferenceMode;
	movement_id: string | null;
	perf_metric: PerformanceMetric | null;
	perf_sets: number | null;
	perf_reps: number | null;
	perf_weight: number | null;
	perf_duration_seconds: number | null;
	/** A rolling reference: the days before the window; null: the pathway's period */
	reference_days: number | null;
	reference_stat: ReferenceStat | null;
	exclude_indicator_id: string | null;
	/** Days in a row: the end condition */
	end_comparator: CriterionComparator | null;
	end_threshold: number | null;
	end_count: number | null;
	perf_within_tolerance: boolean;
	/** A rolling reference capped at the pathway's period plus this offset */
	reference_cap_plus: number | null;
	/** A rolling reference read this many days further back */
	reference_offset_days: number | null;
	/** An episode: the watch rules of the pathway it reads; null for every other kind */
	episode_rule_ids: string[] | null;
};

export type GroupDraft = { id: string; label: string | null; min_met: number };

export type StageDraft = {
	id: string;
	name: string;
	expected_days: number | null;
	note: string | null;
	program_day_ids: string[];
	groups: GroupDraft[];
	criteria: CriterionDraft[];
};

export type PathwayDocument = {
	name: string;
	note: string | null;
	baseline_from: DayKey | null;
	baseline_to: DayKey | null;
	stages: StageDraft[];
	/** Watch rules of every stage */
	watch: CriterionDraft[];
};

/** What a saved pathway reads like (a PathwayDetail fits) */
export type SavedPathway = {
	name: string;
	note: string | null;
	baseline_from: string | null;
	baseline_to: string | null;
	stages: {
		id: string;
		position: number;
		name: string;
		expected_days: number | null;
		note: string | null;
		day_ids: string[];
	}[];
	groups: CriterionGroup[];
	criteria: Criterion[];
};

const byPosition = (a: { position: number }, b: { position: number }) =>
	a.position - b.position;

export function criterionDraft(c: Criterion): CriterionDraft {
	return {
		id: c.id,
		group_id: c.group_id,
		role: c.role,
		kind: c.kind,
		label: c.label,
		indicator_id: c.indicator_id,
		aggregate: c.aggregate,
		comparator: c.comparator,
		threshold: c.threshold,
		reference: c.reference,
		window_days: c.window_days,
		count_min: c.count_min,
		count_max: c.count_max,
		min_entries: c.min_entries,
		program_day_id: c.program_day_id,
		session_measure: c.session_measure,
		watch_action: c.watch_action,
		reference_mode: c.reference_mode ?? "absolute",
		movement_id: c.movement_id ?? null,
		perf_metric: c.perf_metric ?? null,
		perf_sets: c.perf_sets ?? null,
		perf_reps: c.perf_reps ?? null,
		perf_weight: c.perf_weight ?? null,
		perf_duration_seconds: c.perf_duration_seconds ?? null,
		reference_days: c.reference_days ?? null,
		reference_stat: c.reference_stat ?? null,
		exclude_indicator_id: c.exclude_indicator_id ?? null,
		end_comparator: c.end_comparator ?? null,
		end_threshold: c.end_threshold ?? null,
		end_count: c.end_count ?? null,
		perf_within_tolerance: c.perf_within_tolerance ?? false,
		reference_cap_plus: c.reference_cap_plus ?? null,
		reference_offset_days: c.reference_offset_days ?? null,
		episode_rule_ids: c.episode_rule_ids ? [...c.episode_rule_ids] : null,
	};
}

/** The document of a saved pathway, in its order */
export function documentOf(pathway: SavedPathway): PathwayDocument {
	const criteria = [...pathway.criteria].sort(byPosition);
	return {
		name: pathway.name,
		note: pathway.note,
		baseline_from: pathway.baseline_from,
		baseline_to: pathway.baseline_to,
		stages: [...pathway.stages].sort(byPosition).map((stage) => ({
			id: stage.id,
			name: stage.name,
			expected_days: stage.expected_days,
			note: stage.note,
			program_day_ids: [...stage.day_ids],
			groups: pathway.groups
				.filter((group) => group.stage_id === stage.id)
				.sort(byPosition)
				.map((group) => ({
					id: group.id,
					label: group.label,
					min_met: group.min_met,
				})),
			criteria: criteria
				.filter((c) => c.stage_id === stage.id)
				.map(criterionDraft),
		})),
		watch: criteria.filter((c) => c.stage_id === null).map(criterionDraft),
	};
}

export function emptyDocument(): PathwayDocument {
	return {
		name: "",
		note: null,
		baseline_from: null,
		baseline_to: null,
		stages: [],
		watch: [],
	};
}

/** A criterion of a kind with neutral starting values, ready to be adjusted */
export function newCriterion(
	id: string,
	kind: CriterionKind,
	role: CriterionRole,
): CriterionDraft {
	const base: CriterionDraft = {
		id,
		group_id: null,
		role,
		kind,
		label: null,
		indicator_id: null,
		aggregate: null,
		comparator: null,
		threshold: null,
		reference: "value",
		window_days: null,
		count_min: null,
		count_max: null,
		min_entries: null,
		program_day_id: null,
		session_measure: null,
		watch_action: role === "watch" ? "alert" : null,
		...NO_PERFORMANCE,
	};
	switch (kind) {
		case "indicator":
			return {
				...base,
				aggregate: "average",
				comparator: "lte",
				window_days: 7,
				min_entries: 5,
			};
		case "sessions":
			return { ...base, session_measure: "sessions", count_min: 1 };
		case "min_days":
			return { ...base, count_min: 7 };
		case "manual":
			return base;
		case "performance":
			return {
				...base,
				perf_metric: "reps",
				perf_sets: 3,
				perf_reps: 10,
			};
		case "episode":
			return {
				...base,
				aggregate: "matching_days",
				count_max: 0,
				window_days: 14,
				min_entries: 7,
				episode_rule_ids: [],
			};
	}
}

/** The columns of a performance criterion, empty; and the reference read as before */
const NO_PERFORMANCE = {
	reference_mode: "absolute" as const,
	movement_id: null,
	perf_metric: null,
	perf_sets: null,
	perf_reps: null,
	perf_weight: null,
	perf_duration_seconds: null,
	perf_within_tolerance: false,
	...noAdvancedReference(),
};

/** The rolling reference and the end of days in a row, empty */
function noAdvancedReference() {
	return {
		reference_days: null,
		reference_stat: null,
		exclude_indicator_id: null,
		end_comparator: null,
		end_threshold: null,
		end_count: null,
		reference_cap_plus: null,
		reference_offset_days: null,
		episode_rule_ids: null,
	};
}

/** The limits of a performance criterion's target, as the database checks them */
export const PERFORMANCE_LIMITS = {
	sets: { min: 1, max: 20 },
	reps: { min: 1, max: 1000 },
	weight: { min: 0, max: 1000 },
	seconds: { min: 1, max: 86400 },
} as const;

export const NAME_MAX = 60;
export const NOTE_MAX = 4000;
export const LABEL_MAX = 200;

/** The field of the criterion form a problem concerns */
export type CriterionField =
	| "label"
	| "kind"
	| "indicator_id"
	| "aggregate"
	| "reference"
	| "threshold"
	| "window_days"
	| "min_entries"
	| "count_min"
	| "count_max"
	| "movement_id"
	| "perf_sets"
	| "perf_target"
	| "perf_condition"
	| "reference_days"
	/** The end condition of days in a row */
	| "end"
	/** What an episode reads: its watch rules and its yes / no indicator */
	| "episode_rule_ids";

/**
 * The checks of the database's pathway_criteria_shape, in French, before a criterion is kept: null
 * when it is coherent. `weekly` is whether the indicator read is noted every week.
 */
export function criterionProblem(
	c: CriterionDraft,
	options: { weekly: boolean; hasBaseline: boolean },
): string | null {
	return criterionIssue(c, options)?.message ?? null;
}

/** The same checks as criterionProblem, with the field each problem concerns */
export function criterionIssue(
	c: CriterionDraft,
	options: { weekly: boolean; hasBaseline: boolean },
): { field: CriterionField; message: string } | null {
	const issue = (field: CriterionField, message: string) => ({
		field,
		message,
	});
	const label = c.label?.trim() ?? "";
	if (label.length > LABEL_MAX) {
		return issue("label", `Le texte fait ${LABEL_MAX} caractères au plus.`);
	}
	if (c.role === "watch" && c.kind === "min_days") {
		return issue(
			"kind",
			"Une durée minimale ne peut pas être un point de vigilance.",
		);
	}
	if (c.role === "watch" && c.kind === "performance") {
		return issue(
			"kind",
			"Une performance ne peut pas être un point de vigilance.",
		);
	}
	const window = c.window_days;
	const windowOk = (required: boolean) =>
		window === null
			? !required
			: Number.isInteger(window) && window >= 1 && window <= 180;
	const windowIssue = issue("window_days", "La fenêtre va de 1 à 180 jours.");
	switch (c.kind) {
		case "manual":
			return label === ""
				? issue("label", "Écris la phrase à confirmer.")
				: null;
		case "min_days":
			return c.count_min !== null &&
				Number.isInteger(c.count_min) &&
				c.count_min >= 1 &&
				c.count_min <= 730
				? null
				: issue("count_min", "Indique un nombre de jours entre 1 et 730.");
		case "indicator": {
			if (!c.indicator_id) {
				return issue("indicator_id", "Choisis un indicateur.");
			}
			if (c.threshold === null || !Number.isFinite(c.threshold)) {
				return issue("threshold", "Indique une valeur.");
			}
			if (!windowOk(true)) return windowIssue;
			if (options.weekly && (window as number) % 7 !== 0) {
				return issue(
					"window_days",
					"Un indicateur noté chaque semaine se lit sur un nombre entier de semaines (7, 14, 28…).",
				);
			}
			if (
				c.min_entries === null ||
				!Number.isInteger(c.min_entries) ||
				c.min_entries < 1 ||
				c.min_entries > (window as number)
			) {
				return issue(
					"min_entries",
					"Le nombre de valeurs nécessaires va de 1 à la taille de la fenêtre.",
				);
			}
			if (c.reference === "baseline") {
				if (c.aggregate !== "average" && c.aggregate !== "consecutive_days") {
					return issue(
						"aggregate",
						"La comparaison avec la référence se fait sur la moyenne ou jour par jour.",
					);
				}
				if (c.reference_days !== null) {
					if (
						!Number.isInteger(c.reference_days) ||
						c.reference_days < 2 ||
						c.reference_days > 180
					) {
						return issue(
							"reference_days",
							"La référence glissante va de 2 à 180 jours.",
						);
					}
					if (
						c.reference_offset_days !== null &&
						(!Number.isInteger(c.reference_offset_days) ||
							c.reference_offset_days < 1 ||
							c.reference_offset_days > 180)
					) {
						return issue(
							"reference_days",
							"Le décalage de la référence va de 1 à 180 jours.",
						);
					}
					if (
						c.reference_cap_plus !== null &&
						!Number.isFinite(c.reference_cap_plus)
					) {
						return issue("reference_days", "Indique la marge du plafond.");
					}
					if (c.reference_cap_plus !== null && !options.hasBaseline) {
						return issue(
							"reference",
							"Le plafond se lit sur la période de référence : ce parcours n’en a pas.",
						);
					}
				} else if (!options.hasBaseline) {
					return issue(
						"reference",
						"Ce parcours n’a pas de période de référence.",
					);
				}
			}
			if (c.aggregate === "consecutive_days") {
				if (
					c.count_min === null ||
					!Number.isInteger(c.count_min) ||
					c.count_min < 1 ||
					c.count_min > (window as number)
				) {
					return issue(
						"count_min",
						"Le nombre de jours de suite va de 1 à la taille de la fenêtre.",
					);
				}
				const ends = [c.end_comparator, c.end_threshold, c.end_count];
				if (ends.some((value) => value !== null)) {
					if (c.end_threshold === null || !Number.isFinite(c.end_threshold)) {
						return issue("end", "Indique la valeur de fin.");
					}
					if (
						c.end_count === null ||
						!Number.isInteger(c.end_count) ||
						c.end_count < 1 ||
						c.end_count > 180
					) {
						return issue(
							"end",
							"Le nombre de jours de suite de la fin va de 1 à 180.",
						);
					}
				}
			}
			if (c.aggregate === "matching_days") {
				if (c.count_min === null && c.count_max === null) {
					return issue(
						"count_min",
						"Indique un nombre de jours minimal ou maximal.",
					);
				}
				if (
					c.count_min !== null &&
					(c.count_min < 1 || c.count_min > (window as number))
				) {
					return issue(
						"count_min",
						"Le nombre de jours minimal va de 1 à la taille de la fenêtre.",
					);
				}
				if (
					c.count_max !== null &&
					(c.count_max < 0 || c.count_max > (window as number))
				) {
					return issue(
						"count_max",
						"Le nombre de jours maximal va de 0 à la taille de la fenêtre.",
					);
				}
				if (
					c.count_min !== null &&
					c.count_max !== null &&
					c.count_max < c.count_min
				) {
					return issue(
						"count_max",
						"Le maximum ne peut pas être inférieur au minimum.",
					);
				}
			}
			return null;
		}
		case "performance":
			return performanceIssue(c, windowOk(false) ? null : windowIssue);
		case "episode":
			return episodeIssue(c, windowOk(true) ? null : windowIssue);
		case "sessions": {
			if (c.session_measure === "adherence") {
				if (c.threshold === null || c.threshold < 1 || c.threshold > 100) {
					return issue("threshold", "Indique un pourcentage entre 1 et 100.");
				}
				return windowOk(true) ? null : windowIssue;
			}
			if (
				c.count_min === null ||
				!Number.isInteger(c.count_min) ||
				c.count_min < 1 ||
				c.count_min > 730
			) {
				return issue("count_min", "Indique un nombre entre 1 et 730.");
			}
			return windowOk(false) ? null : windowIssue;
		}
	}
}

// The checks of an episode: something to read, a window, the days with something read, the count
function episodeIssue(
	c: CriterionDraft,
	windowIssue: { field: CriterionField; message: string } | null,
): { field: CriterionField; message: string } | null {
	const issue = (field: CriterionField, message: string) => ({
		field,
		message,
	});
	if ((c.episode_rule_ids ?? []).length === 0 && !c.indicator_id) {
		return issue(
			"episode_rule_ids",
			"Choisis au moins un point de vigilance ou un indicateur oui / non.",
		);
	}
	if (windowIssue) return windowIssue;
	const window = c.window_days as number;
	if (
		c.min_entries === null ||
		!Number.isInteger(c.min_entries) ||
		c.min_entries < 1 ||
		c.min_entries > window
	) {
		return issue(
			"min_entries",
			"Le nombre de jours renseignés nécessaires va de 1 à la taille de la fenêtre.",
		);
	}
	const within = (value: number | null, min: number) =>
		value !== null &&
		Number.isInteger(value) &&
		value >= min &&
		value <= window;
	switch (c.aggregate) {
		case "matching_days":
			if (c.count_min === null && c.count_max === null) {
				return issue(
					"count_min",
					"Indique un nombre de jours minimal ou maximal.",
				);
			}
			if (c.count_min !== null && !within(c.count_min, 1)) {
				return issue(
					"count_min",
					"Le nombre de jours minimal va de 1 à la taille de la fenêtre.",
				);
			}
			if (c.count_max !== null && !within(c.count_max, 0)) {
				return issue(
					"count_max",
					"Le nombre de jours maximal va de 0 à la taille de la fenêtre.",
				);
			}
			if (
				c.count_min !== null &&
				c.count_max !== null &&
				c.count_max < c.count_min
			) {
				return issue(
					"count_max",
					"Le maximum ne peut pas être inférieur au minimum.",
				);
			}
			return null;
		case "consecutive_days":
		case "starts":
			return within(c.count_min, 1)
				? null
				: issue(
						"count_min",
						c.aggregate === "starts"
							? "Le nombre d’épisodes va de 1 à la taille de la fenêtre."
							: "Le nombre de jours de suite va de 1 à la taille de la fenêtre.",
					);
		default:
			return issue("aggregate", "Choisis ce que l’épisode compte.");
	}
}

const inRange = (value: number | null, range: { min: number; max: number }) =>
	value !== null &&
	Number.isFinite(value) &&
	value >= range.min &&
	value <= range.max;

const isWhole = (value: number | null) =>
	value !== null && Number.isInteger(value);

// The checks of pathway_criteria_performance: a movement, a number of sets, the target of the measure
function performanceIssue(
	c: CriterionDraft,
	windowIssue: { field: CriterionField; message: string } | null,
): { field: CriterionField; message: string } | null {
	const issue = (field: CriterionField, message: string) => ({
		field,
		message,
	});
	const limits = PERFORMANCE_LIMITS;
	if (!c.movement_id) return issue("movement_id", "Choisis un mouvement.");
	if (!isWhole(c.perf_sets) || !inRange(c.perf_sets, limits.sets)) {
		return issue(
			"perf_sets",
			`Indique un nombre de séries entre ${limits.sets.min} et ${limits.sets.max}.`,
		);
	}
	const reps = issue(
		"perf_target",
		`Indique un nombre de répétitions entre ${limits.reps.min} et ${limits.reps.max}.`,
	);
	const weight = (field: CriterionField) =>
		issue(field, `Indique une charge entre 0 et ${limits.weight.max} kg.`);
	switch (c.perf_metric) {
		case "reps":
			if (!isWhole(c.perf_reps) || !inRange(c.perf_reps, limits.reps)) {
				return reps;
			}
			if (c.perf_weight !== null && !inRange(c.perf_weight, limits.weight)) {
				return weight("perf_condition");
			}
			break;
		case "duration":
			if (
				!isWhole(c.perf_duration_seconds) ||
				!inRange(c.perf_duration_seconds, limits.seconds)
			) {
				return issue("perf_target", "Indique une durée d’au moins 1 seconde.");
			}
			if (c.perf_weight !== null && !inRange(c.perf_weight, limits.weight)) {
				return weight("perf_condition");
			}
			break;
		case "weight":
			if (!inRange(c.perf_weight, limits.weight)) return weight("perf_target");
			if (
				c.perf_reps !== null &&
				(!isWhole(c.perf_reps) || !inRange(c.perf_reps, limits.reps))
			) {
				return { ...reps, field: "perf_condition" };
			}
			break;
		default:
			return issue("perf_target", "Choisis ce que la performance mesure.");
	}
	return windowIssue;
}

/**
 * Clears the columns a criterion's kind and measure do not use, so the row fits the database's
 * shape whatever was typed before switching kind.
 */
export function cleanCriterion(c: CriterionDraft): CriterionDraft {
	const label = c.label?.trim() ? c.label.trim() : null;
	const cleared: CriterionDraft = {
		...c,
		label,
		group_id: c.role === "advance" ? c.group_id : null,
		watch_action: c.role === "watch" ? (c.watch_action ?? "alert") : null,
	};
	const none = {
		indicator_id: null,
		aggregate: null,
		comparator: null,
		threshold: null,
		reference: "value" as const,
		window_days: null,
		count_min: null,
		count_max: null,
		min_entries: null,
		program_day_id: null,
		session_measure: null,
		...NO_PERFORMANCE,
	};
	switch (c.kind) {
		case "performance": {
			const metric = c.perf_metric ?? "reps";
			return {
				...cleared,
				...none,
				movement_id: c.movement_id,
				window_days: c.window_days,
				perf_metric: metric,
				perf_sets: c.perf_sets,
				perf_reps: metric === "duration" ? null : c.perf_reps,
				perf_weight: c.perf_weight,
				perf_duration_seconds:
					metric === "duration" ? c.perf_duration_seconds : null,
				perf_within_tolerance: c.perf_within_tolerance,
			};
		}
		case "manual":
			return { ...cleared, ...none };
		case "min_days":
			return { ...cleared, ...none, count_min: c.count_min };
		case "indicator": {
			const matching = c.aggregate === "matching_days";
			const consecutive = c.aggregate === "consecutive_days";
			const reference =
				c.aggregate === "average" || consecutive ? c.reference : "value";
			const baseline = reference === "baseline";
			const ends = consecutive && c.end_comparator !== null;
			return {
				...cleared,
				...none,
				indicator_id: c.indicator_id,
				aggregate: c.aggregate,
				comparator: c.comparator,
				threshold: c.threshold,
				reference,
				reference_mode: baseline ? c.reference_mode : "absolute",
				reference_days: baseline ? c.reference_days : null,
				reference_stat: baseline && c.reference_days ? c.reference_stat : null,
				reference_cap_plus:
					baseline && c.reference_days ? c.reference_cap_plus : null,
				reference_offset_days:
					baseline && c.reference_days ? c.reference_offset_days : null,
				exclude_indicator_id: baseline ? c.exclude_indicator_id : null,
				window_days: c.window_days,
				min_entries: c.min_entries,
				count_min: matching || consecutive ? c.count_min : null,
				count_max: matching ? c.count_max : null,
				end_comparator: ends ? c.end_comparator : null,
				end_threshold: ends ? c.end_threshold : null,
				end_count: ends ? c.end_count : null,
			};
		}
		case "episode": {
			const matching = c.aggregate === "matching_days";
			return {
				...cleared,
				...none,
				indicator_id: c.indicator_id,
				aggregate: c.aggregate,
				window_days: c.window_days,
				min_entries: c.min_entries,
				count_min: c.count_min,
				count_max: matching ? c.count_max : null,
				episode_rule_ids: [...(c.episode_rule_ids ?? [])],
			};
		}
		case "sessions": {
			const adherence = c.session_measure === "adherence";
			return {
				...cleared,
				...none,
				session_measure: c.session_measure,
				program_day_id: c.program_day_id,
				window_days: c.window_days,
				threshold: adherence ? c.threshold : null,
				count_min: adherence ? null : c.count_min,
			};
		}
	}
}

/**
 * The labels of the watch rules an episode reads, in its order, from the document being edited (a
 * rule without a label reads « Point de vigilance sans nom »)
 */
export function episodeRuleLabels(
	doc: Pick<PathwayDocument, "stages" | "watch">,
	c: Pick<CriterionDraft, "episode_rule_ids">,
): string[] {
	const rules = [
		...doc.watch,
		...doc.stages.flatMap((stage) => stage.criteria),
	];
	return (c.episode_rule_ids ?? []).flatMap((id) => {
		const rule = rules.find((item) => item.id === id);
		return rule ? [rule.label ?? "Point de vigilance sans nom"] : [];
	});
}

/** A group must be able to be met: problems in French, or null */
export function stageProblem(stage: StageDraft): string | null {
	return stageIssue(stage)?.message ?? null;
}

/** The same checks as stageProblem, with the field each concerns: the name, or `group:<id>` */
export function stageIssue(
	stage: StageDraft,
): { field: "name" | `group:${string}`; message: string } | null {
	if (stage.name.trim() === "" || stage.name.trim().length > NAME_MAX) {
		return {
			field: "name",
			message: `Le nom d’une étape fait de 1 à ${NAME_MAX} caractères.`,
		};
	}
	for (const group of stage.groups) {
		const count = stage.criteria.filter((c) => c.group_id === group.id).length;
		if (group.min_met < 1 || group.min_met > count) {
			return {
				field: `group:${group.id}`,
				message: `Le groupe « ${group.label ?? "sans nom"} » demande ${group.min_met} critères remplis mais n’en contient que ${count}.`,
			};
		}
	}
	return null;
}
