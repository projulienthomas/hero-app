// Evaluating the criteria of the current stage (ADR-0004). Each criterion reads a window ending
// today, cut at the day the stage was entered: nothing from before the stage counts. A day without a
// value is absent, never a zero, and a window with fewer values than the criterion asks for is
// "insufficient data", never a failure. A performance criterion reads the working sets of its movement
// logged in the window (one session must hold them all), and with perf_within_tolerance only the
// sessions whose feel stayed within the slot's tolerance. A manual criterion is only ever confirmed by
// the user. The reference of a criterion is the pathway's fixed period, or the days before the window
// (a rolling reference, its mean or median, without the days a yes / no indicator marks). Days in a row
// read each day: the state starts once the condition held count_min days in a row and ends once the end
// condition held end_count days in a row (without one, as soon as the condition no longer holds). A
// stage can be passed once each criterion outside a group is met and each "k of n" group is ("A ou B"
// when one is enough). Pure, unit-tested with `npm test`.
import { addDays, dayRange, daysBetween, mondayOf } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import {
	adherenceText,
	aggregateText,
	groupText,
	consecutiveText,
	insufficientText,
	matchingText,
	minDaysText,
	performanceText,
	ruleText,
	sessionsText,
	shortDay,
} from "./explain.ts";
import type {
	ActiveDay,
	Criterion,
	CriterionGroup,
	DayKey,
	PerformanceFact,
	PerformanceSet,
	SessionFact,
} from "./model.ts";
import { adherence } from "./streaks.ts";

export type CriterionStatus =
	| "met"
	| "not_met"
	| "insufficient_data"
	/** A manual advance criterion not confirmed since the stage was entered */
	| "to_confirm"
	| "confirmed"
	/** A manual watch rule: a reminder shown, never triggered */
	| "note";

export type CriterionResult = {
	criterion: Criterion;
	status: CriterionStatus;
	/** What was measured (an average, a count, a percentage); null when nothing was */
	value: number | null;
	/** What the rule asks for */
	target: number | null;
	/** Values or sessions retained */
	counted: number;
	/** Days (or expected sessions) of the effective window */
	possible: number;
	/** 0 to 1, for a bar; null when a bar would not mean anything */
	progress: number | null;
	/** The rule in the user's terms */
	rule: string;
	/** What the evaluation counts: "12 jours sur 14 à 3 ou moins" */
	text: string;
	/** Days in a row: the day the state started, while it holds */
	since?: DayKey | null;
	/** The reference the value was compared to (the last day's for days in a row), when one was read */
	reference?: number | null;
};

export type EvalContext = {
	today: DayKey;
	/** The day the stage was entered */
	enteredOn: DayKey;
	indicators: Pick<Indicator, "id" | "name" | "kind" | "unit" | "cadence">[];
	entries: Entry[];
	sessions: SessionFact[];
	/** Every program day with its cadence (activeDays without the stages), for adherence and names */
	days: ActiveDay[];
	/** The program days linked to the stage */
	stageDayIds: string[];
	baseline: { from: DayKey; to: DayKey } | null;
	/** The movements done, for performance criteria (missing: none read) */
	performances?: PerformanceFact[];
	/** The names of the movements performance criteria read */
	movements?: { id: string; name: string }[];
};

/** A criterion counts toward passing the stage */
export const isDone = (status: CriterionStatus) =>
	status === "met" || status === "confirmed";

/** First day of the effective window: the window ending today, never before the stage */
export function windowStart(
	windowDays: number | null,
	ctx: Pick<EvalContext, "today" | "enteredOn">,
): DayKey {
	if (windowDays === null) return ctx.enteredOn;
	const start = addDays(ctx.today, -(windowDays - 1));
	return start > ctx.enteredOn ? start : ctx.enteredOn;
}

const average = (values: number[]) =>
	values.reduce((sum, value) => sum + value, 0) / values.length;

const clamp = (value: number) => Math.max(0, Math.min(1, value));

function evaluateIndicator(
	c: Criterion,
	ctx: EvalContext,
	base: Pick<CriterionResult, "criterion" | "rule">,
): CriterionResult {
	const indicator =
		ctx.indicators.find((item) => item.id === c.indicator_id) ?? null;
	const start = windowStart(c.window_days, ctx);
	const days = start > ctx.today ? [] : dayRange(start, ctx.today);
	const weekly = indicator?.cadence === "weekly";
	const possible = weekly
		? days.filter((day) => mondayOf(day) === day).length
		: days.length;
	const values = ctx.entries
		.filter(
			(entry) =>
				entry.indicator_id === c.indicator_id &&
				entry.entry_date >= start &&
				entry.entry_date <= ctx.today &&
				entry.value_number !== null,
		)
		.map((entry) => entry.value_number as number);
	const counted = values.length;
	const needed = c.min_entries ?? 1;
	const threshold = c.threshold ?? 0;
	// A difference with the baseline carries floating-point error (1.2 − 1 is 0.19999…): one exactly at
	// the threshold meets it
	const tolerance = (value: number) =>
		c.reference === "baseline"
			? 1e-9 * Math.max(1, Math.abs(value), Math.abs(threshold))
			: 0;
	const holds = (value: number) =>
		c.comparator === "lte"
			? value <= threshold + tolerance(value)
			: value >= threshold - tolerance(value);
	const insufficient = (text: string, progress: number | null) => ({
		...base,
		status: "insufficient_data" as const,
		value: null,
		target: null,
		counted,
		possible,
		progress,
		text,
	});

	if (!indicator) return insufficient("Indicateur introuvable", null);
	if (counted < needed) {
		return insufficient(insufficientText(counted, needed), counted / needed);
	}

	if (c.aggregate === "matching_days") {
		const matching = values.filter(holds).length;
		const met =
			(c.count_min === null || matching >= c.count_min) &&
			(c.count_max === null || matching <= c.count_max);
		return {
			...base,
			status: met ? "met" : "not_met",
			value: matching,
			target: c.count_min ?? c.count_max,
			counted,
			possible,
			progress: c.count_min !== null ? clamp(matching / c.count_min) : null,
			text: matchingText(matching, possible, c, indicator),
		};
	}

	if (c.aggregate === "consecutive_days") {
		return evaluateConsecutive(c, ctx, base, {
			start,
			counted,
			possible,
			indicator,
			holds,
		});
	}

	let value: number;
	let referenceValue: number | null = null;
	if (c.reference === "baseline") {
		const reference = referenceOf(c, ctx, start);
		if (reference === null) {
			return insufficient(
				c.reference_days
					? "Aucune valeur sur les jours de référence"
					: "Aucune valeur sur la période de référence",
				null,
			);
		}
		referenceValue = reference;
		const difference = average(values) - reference;
		if (c.reference_mode === "percent") {
			// A percentage of nothing means nothing: a reference at zero cannot be compared in %
			if (reference === 0) {
				return insufficient("Référence à 0 : pas de pourcentage possible", null);
			}
			value = (difference / Math.abs(reference)) * 100;
		} else {
			value = difference;
		}
	} else if (c.aggregate === "sum") {
		value = values.reduce((sum, item) => sum + item, 0);
	} else if (c.aggregate === "min") {
		value = Math.min(...values);
	} else if (c.aggregate === "max") {
		value = Math.max(...values);
	} else {
		value = average(values);
	}
	const met = holds(value);
	let progress: number | null = null;
	if (c.reference !== "baseline") {
		if (met) progress = 1;
		else if (c.comparator === "gte" && threshold > 0 && value >= 0) {
			progress = clamp(value / threshold);
		} else if (c.comparator === "lte" && threshold >= 0 && value > 0) {
			progress = clamp(threshold / value);
		}
	}
	return {
		...base,
		status: met ? "met" : "not_met",
		value,
		target: threshold,
		counted,
		possible,
		progress,
		text: aggregateText(value, c, indicator),
		reference: referenceValue,
	};
}

/** The median of values (not empty) */
export function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1
		? sorted[middle]
		: (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The reference of a criterion for a window or a day starting at `start`: the values of the pathway's
 * fixed period, or of the reference_days days before `start`, without the days the excluded yes / no
 * indicator is « oui »; their mean, or their median. null when no value is left.
 */
export function referenceOf(
	c: Pick<
		Criterion,
		"indicator_id" | "reference_days" | "reference_stat" | "exclude_indicator_id"
	>,
	ctx: Pick<EvalContext, "entries" | "baseline">,
	start: DayKey,
): number | null {
	const span = c.reference_days
		? { from: addDays(start, -c.reference_days), to: addDays(start, -1) }
		: ctx.baseline;
	if (!span) return null;
	const excluded = new Set(
		c.exclude_indicator_id
			? ctx.entries
					.filter(
						(entry) =>
							entry.indicator_id === c.exclude_indicator_id &&
							entry.value_number === 1,
					)
					.map((entry) => entry.entry_date)
			: [],
	);
	const values = ctx.entries
		.filter(
			(entry) =>
				entry.indicator_id === c.indicator_id &&
				entry.entry_date >= span.from &&
				entry.entry_date <= span.to &&
				entry.value_number !== null &&
				!excluded.has(entry.entry_date),
		)
		.map((entry) => entry.value_number as number);
	if (values.length === 0) return null;
	return c.reference_stat === "median" ? median(values) : average(values);
}

/**
 * Days in a row, read day by day over the window: each day's value (or its difference with the
 * reference of that day) is compared to the threshold. The state starts the day the condition has held
 * count_min days in a row and ends the day the end condition has held end_count days in a row; without
 * an end condition, the first day the condition no longer holds. A day without a value (or without a
 * reference) breaks a run without ending the state. Met while the state holds today.
 */
function evaluateConsecutive(
	c: Criterion,
	ctx: EvalContext,
	base: Pick<CriterionResult, "criterion" | "rule">,
	read: {
		start: DayKey;
		counted: number;
		possible: number;
		indicator: Pick<Indicator, "name" | "kind" | "unit" | "cadence">;
		holds: (value: number) => boolean;
	},
): CriterionResult {
	const required = c.count_min ?? 1;
	const endRequired = c.end_count ?? 1;
	const weekly = read.indicator.cadence === "weekly";
	const byDay = new Map<DayKey, number>();
	for (const entry of ctx.entries) {
		if (
			entry.indicator_id === c.indicator_id &&
			entry.value_number !== null &&
			entry.entry_date >= read.start &&
			entry.entry_date <= ctx.today
		) {
			byDay.set(entry.entry_date, entry.value_number);
		}
	}
	const endThreshold = c.end_threshold ?? 0;
	const endHolds = (value: number) =>
		c.end_comparator === "lte"
			? value <= endThreshold + 1e-9 * Math.max(1, Math.abs(value))
			: value >= endThreshold - 1e-9 * Math.max(1, Math.abs(value));

	let run = 0;
	let endRun = 0;
	let since: DayKey | null = null;
	let reference: number | null = null;
	const days = read.start > ctx.today ? [] : dayRange(read.start, ctx.today);
	for (const day of days) {
		if (weekly && mondayOf(day) !== day) continue;
		const raw = byDay.get(day);
		let value: number | null = raw ?? null;
		if (value !== null && c.reference === "baseline") {
			const dayReference = referenceOf(c, ctx, day);
			if (dayReference === null) value = null;
			else {
				reference = dayReference;
				if (c.reference_mode === "percent") {
					value =
						dayReference === 0
							? null
							: ((value - dayReference) / Math.abs(dayReference)) * 100;
				} else value -= dayReference;
			}
		}
		if (value === null) {
			run = 0;
			endRun = 0;
			continue;
		}
		const holds = read.holds(value);
		const ends = c.end_comparator ? endHolds(value) : !holds;
		run = holds ? run + 1 : 0;
		endRun = ends ? endRun + 1 : 0;
		if (since === null) {
			if (run >= required) {
				since = day;
				endRun = 0;
			}
		} else if (endRun >= (c.end_comparator ? endRequired : 1)) {
			since = null;
			// The run that ended the state cannot start it again on the same days
			if (!holds) run = 0;
		}
	}

	if (read.counted < (c.min_entries ?? 1)) {
		return {
			...base,
			status: "insufficient_data",
			value: null,
			target: required,
			counted: read.counted,
			possible: read.possible,
			progress: read.counted / (c.min_entries ?? 1),
			text: insufficientText(read.counted, c.min_entries ?? 1),
			since: null,
			reference,
		};
	}
	const met = since !== null;
	return {
		...base,
		status: met ? "met" : "not_met",
		value: run,
		target: required,
		counted: read.counted,
		possible: read.possible,
		progress: met ? 1 : clamp(run / required),
		text: consecutiveText(c, {
			run,
			since,
			endRun: met && c.end_comparator ? endRun : null,
			weekly,
		}),
		since,
		reference,
	};
}

function evaluateSessions(
	c: Criterion,
	ctx: EvalContext,
	base: Pick<CriterionResult, "criterion" | "rule">,
): CriterionResult {
	const start = windowStart(c.window_days, ctx);
	// One day, or the days of the stage; a stage without days counts every session
	const dayIds = c.program_day_id ? [c.program_day_id] : ctx.stageDayIds;
	const counts = (session: SessionFact) =>
		session.done &&
		session.day >= start &&
		session.day <= ctx.today &&
		(dayIds.length === 0 ||
			(session.programDayId !== null && dayIds.includes(session.programDayId)));
	const possible = start > ctx.today ? 0 : daysBetween(start, ctx.today) + 1;

	if (c.session_measure === "adherence") {
		let done = 0;
		let expected = 0;
		for (const id of dayIds) {
			const day = ctx.days.find((item) => item.id === id);
			if (!day) continue;
			const result = adherence(
				{ ...day, activeSince: null },
				ctx.sessions,
				start,
				ctx.today,
			);
			done += result.done;
			expected += result.expected;
		}
		const threshold = c.threshold ?? 100;
		if (expected === 0) {
			return {
				...base,
				status: "insufficient_data",
				value: null,
				target: threshold,
				counted: 0,
				possible: 0,
				progress: null,
				text: "Aucune séance prévue pour l’instant",
			};
		}
		const rate = (done / expected) * 100;
		return {
			...base,
			status: rate >= threshold ? "met" : "not_met",
			value: rate,
			target: threshold,
			counted: done,
			possible: expected,
			progress: clamp(rate / threshold),
			text: adherenceText(done, expected, threshold),
		};
	}

	const retained = ctx.sessions.filter(counts);
	const measure =
		c.session_measure === "active_days" ? "active_days" : "sessions";
	const count =
		measure === "sessions"
			? retained.length
			: new Set(retained.map((session) => session.day)).size;
	const required = c.count_min ?? 1;
	return {
		...base,
		status: count >= required ? "met" : "not_met",
		value: count,
		target: required,
		counted: count,
		possible,
		progress: clamp(count / required),
		text: sessionsText(count, required, measure),
	};
}

/**
 * The best a session of the window reached toward a performance criterion: the most sets that count
 * (at most the number asked for), then the most the last of them reached. A set counts when it meets
 * the other condition (a load for reps or a duration, reps for a weight). Pure.
 */
export function bestPerformance(
	c: Criterion,
	facts: PerformanceFact[],
): { sets: number; value: number } | null {
	if (facts.length === 0) return null;
	const metric = c.perf_metric ?? "reps";
	const required = c.perf_sets ?? 1;
	const measure = (set: PerformanceSet) =>
		metric === "duration"
			? (set.seconds ?? 0)
			: metric === "weight"
				? set.weight
				: set.reps;
	// A set done in reps or in seconds; a load of 0 is a load
	const done = (set: PerformanceSet) => set.reps > 0 || (set.seconds ?? 0) > 0;
	const counts = (set: PerformanceSet) =>
		done(set) &&
		(metric === "weight"
			? c.perf_reps == null || set.reps >= c.perf_reps
			: set.weight >= (c.perf_weight ?? 0));
	let best = { sets: 0, value: 0 };
	for (const fact of facts) {
		const top = fact.sets
			.filter(counts)
			.map(measure)
			.filter((value) => metric === "weight" || value > 0)
			.sort((a, b) => b - a)
			.slice(0, required);
		const value = top.at(-1) ?? 0;
		if (
			top.length > best.sets ||
			(top.length === best.sets && value > best.value)
		) {
			best = { sets: top.length, value };
		}
	}
	return best;
}

function evaluatePerformance(
	c: Criterion,
	ctx: EvalContext,
	base: Pick<CriterionResult, "criterion" | "rule">,
): CriterionResult {
	const start = windowStart(c.window_days, ctx);
	const facts = (ctx.performances ?? []).filter(
		(fact) =>
			// A variant done for a slot of this movement counts (ADR-0013); a criterion on a movement
			// that is itself a variant counts that movement only
			(fact.movementId === c.movement_id ||
				fact.slotMovementId === c.movement_id) &&
			fact.day >= start &&
			fact.day <= ctx.today &&
			// A session past the tolerance (or without its feel) does not count toward it
			(!c.perf_within_tolerance || fact.withinTolerance !== false),
	);
	const required = c.perf_sets ?? 1;
	const metric = c.perf_metric ?? "reps";
	const target =
		metric === "duration"
			? (c.perf_duration_seconds ?? 0)
			: metric === "weight"
				? (c.perf_weight ?? 0)
				: (c.perf_reps ?? 0);
	const best = bestPerformance(c, facts);
	if (!best) {
		const past =
			c.perf_within_tolerance &&
			(ctx.performances ?? []).some(
				(fact) =>
					fact.movementId === c.movement_id &&
					fact.day >= start &&
					fact.day <= ctx.today,
			);
		return {
			...base,
			status: "insufficient_data",
			value: null,
			target,
			counted: 0,
			possible: required,
			progress: null,
			text: past
				? "Aucune séance dans la tolérance pour l’instant"
				: "Aucune série enregistrée pour l’instant",
		};
	}
	const met = best.sets >= required && best.value >= target;
	return {
		...base,
		status: met ? "met" : "not_met",
		value: best.value,
		target,
		counted: best.sets,
		possible: required,
		progress: met
			? 1
			: clamp(
					(best.sets / required) * (target > 0 ? best.value / target : 1),
				),
		text: performanceText(c, best),
	};
}

export function evaluateCriterion(
	c: Criterion,
	ctx: EvalContext,
): CriterionResult {
	const indicator =
		ctx.indicators.find((item) => item.id === c.indicator_id) ?? null;
	const dayName =
		ctx.days.find((day) => day.id === c.program_day_id)?.name ?? null;
	const movementName =
		ctx.movements?.find((movement) => movement.id === c.movement_id)?.name ??
		null;
	const base = {
		criterion: c,
		rule: ruleText(c, {
			indicator,
			dayName,
			movementName,
			excludeName:
				ctx.indicators.find((item) => item.id === c.exclude_indicator_id)
					?.name ?? null,
		}),
	};

	switch (c.kind) {
		case "indicator":
			return evaluateIndicator(c, ctx, base);
		case "sessions":
			return evaluateSessions(c, ctx, base);
		case "performance":
			return evaluatePerformance(c, ctx, base);
		case "min_days": {
			const days = daysBetween(ctx.enteredOn, ctx.today) + 1;
			const required = c.count_min ?? 1;
			return {
				...base,
				status: days >= required ? "met" : "not_met",
				value: days,
				target: required,
				counted: days,
				possible: required,
				progress: clamp(days / required),
				text: minDaysText(Math.min(days, required), required),
			};
		}
		case "manual": {
			const none = {
				...base,
				value: null,
				target: null,
				counted: 0,
				possible: 0,
			};
			if (c.role === "watch") {
				return { ...none, status: "note", progress: null, text: "Repère" };
			}
			// A confirmation from an earlier visit of the stage does not count again
			const confirmed =
				c.confirmed_on !== null && c.confirmed_on >= ctx.enteredOn;
			return confirmed
				? {
						...none,
						status: "confirmed",
						progress: 1,
						text: `Confirmé le ${shortDay(c.confirmed_on as DayKey)}`,
					}
				: { ...none, status: "to_confirm", progress: 0, text: "À confirmer" };
		}
	}
}

export type GroupResult = {
	group: CriterionGroup;
	status: "met" | "not_met";
	met: number;
	total: number;
	/** "3 sur 6 remplis, 3 requis" */
	text: string;
	results: CriterionResult[];
};

export type StageEvaluation = {
	/** Advance criteria outside a group, in order */
	advance: CriterionResult[];
	groups: GroupResult[];
	/** Watch rules of the stage and of the whole pathway */
	watch: CriterionResult[];
	/** Criteria outside a group plus groups, and how many of them are met */
	met: number;
	total: number;
	/** Every criterion outside a group and every group is met (and there is at least one) */
	passable: boolean;
	/** Manual criteria whose confirmation would make the stage passable */
	pending: CriterionResult[];
};

const byPosition = (a: { position: number }, b: { position: number }) =>
	a.position - b.position;

/** The criteria of a stage (and the pathway's watch rules) evaluated on a context */
export function evaluateStage(
	stageId: string,
	criteria: Criterion[],
	groups: CriterionGroup[],
	ctx: EvalContext,
): StageEvaluation {
	const own = [...criteria].sort(byPosition);
	const stageGroups = groups
		.filter((group) => group.stage_id === stageId)
		.sort(byPosition);
	const groupIds = new Set(stageGroups.map((group) => group.id));
	const advanceAll = own
		.filter((c) => c.role === "advance" && c.stage_id === stageId)
		.map((c) => evaluateCriterion(c, ctx));
	const watch = own
		.filter(
			(c) =>
				c.role === "watch" && (c.stage_id === stageId || c.stage_id === null),
		)
		.map((c) => evaluateCriterion(c, ctx));

	const advance = advanceAll.filter(
		(result) =>
			result.criterion.group_id === null ||
			!groupIds.has(result.criterion.group_id),
	);
	const groupResults: GroupResult[] = stageGroups.map((group) => {
		const results = advanceAll.filter(
			(result) => result.criterion.group_id === group.id,
		);
		const met = results.filter((result) => isDone(result.status)).length;
		return {
			group,
			status: met >= group.min_met ? "met" : "not_met",
			met,
			total: results.length,
			text: groupText(met, results.length, group.min_met),
			results,
		};
	});

	const met =
		advance.filter((result) => isDone(result.status)).length +
		groupResults.filter((group) => group.status === "met").length;
	const total = advance.length + groupResults.length;

	// What confirming every manual criterion still open would change
	const pending: CriterionResult[] = advance.filter(
		(result) => result.status === "to_confirm",
	);
	let blockedOtherwise = advance.some(
		(result) => !isDone(result.status) && result.status !== "to_confirm",
	);
	for (const group of groupResults) {
		if (group.status === "met") continue;
		const open = group.results.filter(
			(result) => result.status === "to_confirm",
		);
		if (group.met + open.length >= group.group.min_met) pending.push(...open);
		else blockedOtherwise = true;
	}

	const passable = total > 0 && met === total;
	return {
		advance,
		groups: groupResults,
		watch,
		met,
		total,
		passable,
		pending: passable || blockedOtherwise ? [] : pending,
	};
}

/** A watch rule whose condition holds (a manual one never does) */
export const isTriggered = (result: CriterionResult) =>
	result.criterion.role === "watch" && result.status === "met";

/** A criterion of a stage that is not current: its rule only, nothing evaluated */
export function ruleOnly(
	c: Criterion,
	names: Pick<EvalContext, "indicators" | "days" | "movements">,
): CriterionResult {
	return {
		criterion: c,
		status: c.kind === "manual" && c.role === "watch" ? "note" : "not_met",
		value: null,
		target: null,
		counted: 0,
		possible: 0,
		progress: null,
		rule: ruleText(c, {
			indicator:
				names.indicators.find((item) => item.id === c.indicator_id) ?? null,
			dayName:
				names.days.find((day) => day.id === c.program_day_id)?.name ?? null,
			movementName:
				names.movements?.find((movement) => movement.id === c.movement_id)
					?.name ?? null,
			excludeName:
				names.indicators.find((item) => item.id === c.exclude_indicator_id)
					?.name ?? null,
		}),
		text: "",
	};
}
