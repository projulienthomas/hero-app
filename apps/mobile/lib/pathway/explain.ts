// The French sentences of the pathways: a criterion's rule in words (the editor's preview, a stage
// that is not current), what its evaluation counts ("12 jours sur 14 à 3 ou moins"), and the
// summaries of a group and a stage. Numbers read with a decimal comma. The app only puts the user's
// own rules into words: it adds no judgement of its own. Pure, unit-tested with `npm test`.
import { formatNumber } from "../journal/values.ts";
import type { Indicator } from "../journal/indicators.ts";
import type {
	Criterion,
	CriterionComparator,
	DayKey,
	PerformanceMetric,
} from "./model.ts";

/** "1 jour", "2 jours", "0 jour" (French keeps 0 and 1 singular) */
export function plural(count: number, singular: string, pluralForm?: string) {
	const word = Math.abs(count) < 2 ? singular : (pluralForm ?? `${singular}s`);
	return `${formatNumber(count)} ${word}`;
}

const MONTHS_SHORT = [
	"janv.",
	"févr.",
	"mars",
	"avr.",
	"mai",
	"juin",
	"juil.",
	"août",
	"sept.",
	"oct.",
	"nov.",
	"déc.",
];

/** "3 nov.", "1er mars" */
export function shortDay(day: DayKey): string {
	const [, month, date] = day.split("-").map(Number);
	return `${date === 1 ? "1er" : date} ${MONTHS_SHORT[month - 1]}`;
}

type IndicatorShape = Pick<Indicator, "name" | "kind" | "unit" | "cadence">;

/** "3 ou moins", "7,5 h ou plus", "oui", "non" */
export function thresholdText(
	comparator: CriterionComparator,
	threshold: number,
	indicator: Pick<Indicator, "kind" | "unit"> | null,
): string {
	if (indicator?.kind === "yes_no") {
		if (comparator === "gte" && threshold > 0 && threshold <= 1) return "oui";
		if (comparator === "lte" && threshold < 1 && threshold >= 0) return "non";
	}
	const unit = indicator?.unit ? ` ${indicator.unit}` : "";
	return `${formatNumber(threshold)}${unit} ${comparator === "lte" ? "ou moins" : "ou plus"}`;
}

/** "à 3 ou moins", "à oui" */
function atThreshold(c: Criterion, indicator: IndicatorShape | null) {
	return `à ${thresholdText(c.comparator ?? "gte", c.threshold ?? 0, indicator)}`;
}

/** "sur 14 jours", "depuis le début de l’étape" */
function scopeText(windowDays: number | null) {
	return windowDays === null
		? "depuis le début de l’étape"
		: `sur ${plural(windowDays, "jour")}`;
}

/** "au moins 12", "au plus 2", "entre 10 et 12" */
function countRange(min: number | null, max: number | null) {
	if (min !== null && max !== null) {
		return min === max ? `exactement ${min}` : `entre ${min} et ${max}`;
	}
	return min !== null ? `au moins ${min}` : `au plus ${max ?? 0}`;
}

const AGGREGATE_LABELS = {
	average: "Moyenne",
	sum: "Total",
	min: "Valeur la plus basse",
	max: "Valeur la plus haute",
} as const;

/**
 * The rule of a criterion in words, with the names it refers to: "« Indicateur A » à 3 ou moins au
 * moins 12 jours sur 14". A manual criterion is its own words.
 */
export function ruleText(
	c: Criterion,
	names: {
		indicator: IndicatorShape | null;
		/** The program day the criterion counts; null: the days of the stage */
		dayName: string | null;
		/** The movement of a performance criterion */
		movementName?: string | null;
	},
): string {
	const indicator = names.indicator;
	const quoted = (name: string | null | undefined) => `« ${name ?? "?"} »`;
	const window = c.window_days ?? 0;
	switch (c.kind) {
		case "manual":
			return c.label ?? "";
		case "min_days":
			return `Au moins ${plural(c.count_min ?? 0, "jour")} dans l’étape`;
		case "indicator": {
			const name = quoted(indicator?.name);
			if (c.aggregate === "matching_days") {
				const unit = indicator?.cadence === "weekly" ? "fois" : "jours";
				return `${name} ${atThreshold(c, indicator)} ${countRange(c.count_min, c.count_max)} ${unit} sur ${window}`;
			}
			const label = AGGREGATE_LABELS[c.aggregate ?? "average"];
			if (c.reference === "baseline") {
				const threshold =
					c.reference_mode === "percent"
						? percentThreshold(c.comparator ?? "gte", c.threshold ?? 0)
						: thresholdText(c.comparator ?? "gte", c.threshold ?? 0, indicator);
				return `${label} de ${name} sur ${plural(window, "jour")} : écart avec la référence de ${threshold}`;
			}
			return `${label} de ${name} sur ${plural(window, "jour")} : ${thresholdText(c.comparator ?? "gte", c.threshold ?? 0, indicator)}`;
		}
		case "performance":
			return performanceRule(c, names.movementName ?? null);
		case "sessions": {
			const of = names.dayName ? ` de ${quoted(names.dayName)}` : "";
			const scope = scopeText(c.window_days);
			if (c.session_measure === "adherence") {
				return `Assiduité${of} de ${formatNumber(c.threshold ?? 0)} % ou plus ${scope}`;
			}
			if (c.session_measure === "active_days") {
				return `Au moins ${plural(c.count_min ?? 0, "jour")} avec une séance${of} ${scope}`;
			}
			return `Au moins ${plural(c.count_min ?? 0, "séance")}${of} ${scope}`;
		}
	}
}

/** "6 valeurs sur 10 nécessaires": a window without enough values yet */
export function insufficientText(counted: number, needed: number): string {
	return `${plural(counted, "valeur")} sur ${needed} ${needed > 1 ? "nécessaires" : "nécessaire"}`;
}

/** "12 jours sur 14 à 3 ou moins", "2 valeurs sur 4 à oui" */
export function matchingText(
	matching: number,
	possible: number,
	c: Criterion,
	indicator: IndicatorShape | null,
): string {
	const unit =
		indicator?.cadence === "weekly"
			? plural(matching, "valeur")
			: plural(matching, "jour");
	return `${unit} sur ${possible} ${atThreshold(c, indicator)}`;
}

// A value rounded to one decimal, or to more when one decimal would put it on the other side of the
// threshold: 0,49 against "0,5 ou plus" reads "0,49", never "0,5" next to a criterion not met. Past
// three decimals it is cut on its own side of the threshold: 0,4996 reads "0,499", never "0,5".
function shownValue(value: number, c: Criterion): number {
	const threshold = c.threshold ?? 0;
	const holds = (shown: number) =>
		c.comparator === "lte" ? shown <= threshold : shown >= threshold;
	for (const decimals of [1, 2, 3]) {
		const factor = 10 ** decimals;
		const shown = Math.round(value * factor) / factor;
		if (holds(shown) === holds(value)) return shown;
	}
	const cut = value < threshold ? Math.floor : Math.ceil;
	return cut(value * 1000) / 1000;
}

/** "Moyenne : 3,2 (3 ou moins requis)", "Moyenne : 0,5 (« non » requis)" */
export function aggregateText(
	value: number,
	c: Criterion,
	indicator: IndicatorShape | null,
): string {
	const unit = indicator?.unit ? ` ${indicator.unit}` : "";
	const rounded = shownValue(value, c);
	const shown = formatNumber(rounded);
	const threshold = thresholdText(
		c.comparator ?? "gte",
		c.threshold ?? 0,
		indicator,
	);
	// "(« non » requis)": a bare "non requis" reads as "not required"
	const required = `${threshold === "oui" || threshold === "non" ? `« ${threshold} »` : threshold} requis`;
	if (c.reference === "baseline" && c.reference_mode === "percent") {
		return `Écart avec la référence : ${rounded > 0 ? "+" : ""}${shown} % (${percentThreshold(c.comparator ?? "gte", c.threshold ?? 0)} requis)`;
	}
	if (c.reference === "baseline") {
		return `Écart avec la référence : ${rounded > 0 ? "+" : ""}${shown}${unit} (${required})`;
	}
	return `${AGGREGATE_LABELS[(c.aggregate ?? "average") as keyof typeof AGGREGATE_LABELS]} : ${shown}${unit} (${required})`;
}

/** "-30 % ou moins", "+10 % ou plus": a difference with the baseline in percent of its average */
export function percentThreshold(
	comparator: CriterionComparator,
	threshold: number,
): string {
	return `${threshold > 0 ? "+" : ""}${formatNumber(threshold)} % ${comparator === "lte" ? "ou moins" : "ou plus"}`;
}

// Performance criteria -----------------------------------------------------------------------------

/** 45 → "45 s", 60 → "1 min", 90 → "1 min 30 s", 3600 → "60 min" */
export function durationText(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	if (total < 60) return `${total} s`;
	const minutes = Math.floor(total / 60);
	const rest = total % 60;
	return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** 0.5 → "0,5 kg" */
export function kgText(weight: number): string {
	return `${formatNumber(weight)} kg`;
}

/** What one set reaches, in its measure: "20 répétitions", "1 min", "40 kg" */
function amountText(metric: PerformanceMetric, value: number): string {
	if (metric === "duration") return durationText(value);
	if (metric === "weight") return kgText(value);
	return plural(value, "répétition");
}

/** The target of a performance criterion: its measure, and the reps or load a set needs besides */
function performanceTarget(c: Criterion): {
	metric: PerformanceMetric;
	sets: number;
	target: number;
} {
	const metric = c.perf_metric ?? "reps";
	const target =
		metric === "duration"
			? (c.perf_duration_seconds ?? 0)
			: metric === "weight"
				? (c.perf_weight ?? 0)
				: (c.perf_reps ?? 0);
	return { metric, sets: c.perf_sets ?? 1, target };
}

/** What else a set needs to count: ", à 0,5 kg ou plus", ", d’au moins 5 répétitions" */
function performanceCondition(c: Criterion): string {
	const metric = c.perf_metric ?? "reps";
	if (metric === "weight") {
		return c.perf_reps ? `, d’au moins ${plural(c.perf_reps, "répétition")}` : "";
	}
	return c.perf_weight ? `, à ${kgText(c.perf_weight)} ou plus` : "";
}

/**
 * "« Exercice B » : 3 séries d’au moins 20 répétitions, à 0,5 kg ou plus, dans une même séance, sur 14
 * jours", "« Exercice C » : une série d’au moins 1 min, depuis le début de l’étape"
 */
function performanceRule(c: Criterion, movementName: string | null): string {
	const { metric, sets, target } = performanceTarget(c);
	const head = sets > 1 ? `${sets} séries` : "une série";
	const what =
		metric === "weight"
			? `${head} à ${kgText(target)} ou plus`
			: `${head} d’au moins ${amountText(metric, target)}`;
	const same = sets > 1 ? ", dans une même séance" : "";
	const scope =
		c.window_days === null
			? ", depuis le début de l’étape"
			: `, sur ${plural(c.window_days, "jour")}`;
	return `« ${movementName ?? "?"} » : ${what}${performanceCondition(c)}${same}${scope}`;
}

/** "3×20", "20 répétitions", "2×45 s", "1 min", "40 kg": sets of one session and what the last reached */
export function performanceAmount(
	metric: PerformanceMetric,
	sets: number,
	value: number,
	required: number,
): string {
	if (required <= 1) return amountText(metric, value);
	const shown =
		metric === "duration"
			? durationText(value)
			: metric === "weight"
				? kgText(value)
				: formatNumber(value);
	return `${sets}×${shown}`;
}

/**
 * Where a performance criterion stands, from the best session of the window: "Actuel : 3×18 sur 3×20",
 * "Actuel : 45 s sur 1 min". Sets that miss the other condition (a load, reps) do not count: "Actuel :
 * aucune série à 0,5 kg ou plus".
 */
export function performanceText(
	c: Criterion,
	best: { sets: number; value: number },
): string {
	const { metric, sets, target } = performanceTarget(c);
	const required = performanceAmount(metric, sets, target, sets);
	if (best.sets === 0) {
		const condition = performanceCondition(c).replace(/^, /, "");
		return `Actuel : aucune série${condition ? ` ${condition}` : ""} (${required} requis)`;
	}
	if (metric === "reps" && sets <= 1) {
		return `Actuel : ${formatNumber(best.value)} sur ${required}`;
	}
	return `Actuel : ${performanceAmount(metric, best.sets, best.value, sets)} sur ${required}`;
}

/** "8 séances (10 requises)", "9 jours avec séance (10 requis)" */
export function sessionsText(
	done: number,
	required: number,
	measure: "sessions" | "active_days",
): string {
	return measure === "sessions"
		? `${plural(done, "séance")} (${required} ${required > 1 ? "requises" : "requise"})`
		: `${plural(done, "jour")} avec séance (${required} requis)`;
}

/** "12 sur 14 prévues · 86 % (80 % requis)" */
export function adherenceText(
	done: number,
	expected: number,
	threshold: number,
): string {
	const rate = Math.round((done / expected) * 100);
	return `${done} sur ${expected} ${expected > 1 ? "prévues" : "prévue"} · ${rate} % (${formatNumber(threshold)} % requis)`;
}

/** "Jour 9 sur 14" */
export function minDaysText(days: number, required: number): string {
	return `Jour ${days} sur ${required}`;
}

/** "3 sur 6 remplis, 3 requis" */
export function groupText(met: number, total: number, minMet: number): string {
	return `${met} sur ${total} ${met > 1 ? "remplis" : "rempli"}, ${minMet} requis`;
}

/** "3 critères sur 5 remplis" */
export function stageSummaryText(met: number, total: number): string {
	return `${plural(met, "critère")} sur ${total} ${met > 1 ? "remplis" : "rempli"}`;
}

/** The fixed words at the foot of a stage: the rules are the user's, applied as they are */
export const RULES_NOTICE =
	"Ces règles sont celles que tu as saisies ou importées. L’application les applique telles quelles et ne donne aucun avis médical.";
