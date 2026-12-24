// The figures under the main card of « Aujourd’hui »: a few journal indicators and the sessions done, each
// with its latest value and a small chart of its last days. A day without a value is left out: it is never
// a zero, and a line never crosses it. Nothing here says whether a value is good or bad. Pure, unit-tested
// with `npm test`.
import { average, seriesOf } from "../journal/aggregates.ts";
import { addDays, daysBetween, mondayOf } from "../journal/dates.ts";
import { inWindow, type Indicator } from "../journal/indicators.ts";
import {
	displayValue,
	entryDateFor,
	formatNumber,
	latestEntry,
	type Entry,
} from "../journal/values.ts";
import type { StageEvaluation } from "../pathway/criteria.ts";
import { shortDay } from "../pathway/explain.ts";
import type { DayKey, SessionFact } from "../pathway/model.ts";

/** Cells of the card, the sessions included */
export const MAX_METRICS = 4;
/** Days drawn for a daily indicator, weeks for a weekly one and for the sessions */
export const CHART_DAYS = 14;
export const CHART_WEEKS = 8;

/** What the card reads: the result of useHomeData fits */
export type MetricsSource = {
	today: DayKey;
	/** Not archived, in their order */
	indicators: Indicator[];
	entries: Entry[];
	facts: SessionFact[];
	followed: {
		overview: {
			evaluation: Pick<StageEvaluation, "advance" | "groups" | "watch"> | null;
		};
	}[];
};

/** Both from 0 to 1: x the time, oldest first, y the value, highest at 1 */
export type ChartPoint = { x: number; y: number };

export type MetricChart =
	/** One list per run of values noted without a gap; a run can be a single point */
	| { kind: "line"; runs: ChartPoint[][] }
	/** A tick per answer, tall for « oui », short for « non » */
	| { kind: "answers"; answers: { x: number; yes: boolean }[] }
	/** A bar per week, the current one last */
	| { kind: "bars"; bars: ChartPoint[] };

export type Metric = {
	id: string;
	target: "journal" | "sessions";
	label: string;
	value: string;
	unit: string | null;
	/** When the value was noted */
	when: string;
	/** What the chart covers: « 14 jours » */
	span: string;
	chart: MetricChart;
	/** The whole cell in one sentence, for VoiceOver */
	spoken: string;
};

const plural = (count: number, word: string) =>
	`${count} ${word}${count > 1 ? "s" : ""}`;

/** The indicators the current stages read, through their criteria and their watch rules */
function stageIndicatorIds(followed: MetricsSource["followed"]): Set<string> {
	return new Set(
		followed.flatMap(({ overview }) => {
			const evaluation = overview.evaluation;
			if (!evaluation) return [];
			return [
				...evaluation.advance,
				...evaluation.groups.flatMap((group) => group.results),
				...evaluation.watch,
			].flatMap(({ criterion }) =>
				criterion.indicator_id ? [criterion.indicator_id] : [],
			);
		}),
	);
}

/**
 * The indicators worth a cell, most relevant first: the ones the user pinned, the ones the current stages
 * read, then the other notes and numbers in the journal's order. A choice has no curve, a periodic check is
 * too rare for these few days, and an indicator out of its period is no longer followed.
 */
function candidates(source: MetricsSource): Indicator[] {
	const inStage = stageIndicatorIds(source.followed);
	const rank = (indicator: Indicator) =>
		indicator.pinned ? 0 : inStage.has(indicator.id) ? 1 : 2;
	return source.indicators
		.filter(
			(indicator) =>
				indicator.kind !== "choice" &&
				indicator.cadence !== "periodic" &&
				inWindow(indicator, source.today) &&
				(indicator.kind !== "yes_no" || rank(indicator) < 2),
		)
		.sort((a, b) => rank(a) - rank(b));
}

function whenText(indicator: Indicator, day: DayKey, today: DayKey): string {
	if (indicator.cadence === "weekly") {
		return day === mondayOf(today)
			? "Cette semaine"
			: `Semaine du ${shortDay(day)}`;
	}
	if (day === today) return "Aujourd’hui";
	return day === addDays(today, -1) ? "Hier" : `Le ${shortDay(day)}`;
}

/** The vertical range of a line: a note keeps its bounds, a number gets some air around its values */
function rangeOf(indicator: Indicator, values: number[]): [number, number] {
	const low = Math.min(...values);
	const high = Math.max(...values);
	if (
		indicator.kind === "scale" &&
		indicator.min_value !== null &&
		indicator.max_value !== null
	) {
		// A value noted before the bounds changed still fits
		return [
			Math.min(low, indicator.min_value),
			Math.max(high, indicator.max_value),
		];
	}
	const margin =
		high === low ? Math.max(1, Math.abs(high) * 0.1) : (high - low) * 0.15;
	return [low - margin, high + margin];
}

function indicatorMetric(
	indicator: Indicator,
	entries: Entry[],
	today: DayKey,
): Metric | null {
	const weekly = indicator.cadence === "weekly";
	const step = weekly ? 7 : 1;
	const slots = weekly ? CHART_WEEKS : CHART_DAYS;
	const last = entryDateFor(indicator, today);
	const from = addDays(last, -(slots - 1) * step);
	const latest = latestEntry(entries, indicator.id, last);
	const points = seriesOf(entries, indicator.id, from).filter(
		(point) => point.date <= last,
	);
	// Nothing recent: an old value would read as today's
	if (!latest || latest.value_number === null || points.length === 0) {
		return null;
	}

	const xOf = (day: DayKey) => daysBetween(from, day) / ((slots - 1) * step);
	const values = points.map((point) => point.value);
	const isScale = indicator.kind === "scale" && indicator.max_value !== null;
	let chart: MetricChart;
	let summary: string;
	if (indicator.kind === "yes_no") {
		const yes = values.filter((value) => value === 1).length;
		chart = {
			kind: "answers",
			answers: points.map((point) => ({
				x: xOf(point.date),
				yes: point.value === 1,
			})),
		};
		summary = `${yes} oui sur ${plural(points.length, "réponse")}`;
	} else {
		const [low, high] = rangeOf(indicator, values);
		const runs: ChartPoint[][] = [];
		points.forEach((point, index) => {
			const drawn = {
				x: xOf(point.date),
				y: high === low ? 0.5 : (point.value - low) / (high - low),
			};
			const previous = points[index - 1];
			if (previous && daysBetween(previous.date, point.date) === step) {
				runs[runs.length - 1].push(drawn);
			} else {
				runs.push([drawn]);
			}
		});
		chart = { kind: "line", runs };
		const mean = average(values) ?? 0;
		summary = `${plural(points.length, "valeur")}, moyenne ${formatNumber(Math.round(mean * 10) / 10)}`;
	}

	const when = whenText(indicator, latest.entry_date, today);
	const read = displayValue(indicator, latest);
	return {
		id: indicator.id,
		target: "journal",
		label: indicator.name,
		value:
			indicator.kind === "yes_no" ? read : formatNumber(latest.value_number),
		unit: isScale
			? `/ ${formatNumber(indicator.max_value as number)}`
			: indicator.unit,
		when,
		span: weekly ? `${slots} semaines` : `${slots} jours`,
		chart,
		spoken: `${indicator.name} : ${read}${isScale ? ` sur ${formatNumber(indicator.max_value as number)}` : ""}, ${when.toLowerCase()} ; sur ${slots} ${weekly ? "semaines" : "jours"} : ${summary}.`,
	};
}

/** The sessions done this week and the weeks before, none drawn before the first session */
function sessionsMetric(facts: SessionFact[], today: DayKey): Metric | null {
	const monday = mondayOf(today);
	const from = addDays(monday, -7 * (CHART_WEEKS - 1));
	const done = facts.filter((fact) => fact.done && fact.day <= today);
	if (!done.some((fact) => fact.day >= from)) return null;

	const first = done.reduce(
		(day, fact) => (fact.day < day ? fact.day : day),
		today,
	);
	// Position bars over the period actually labelled below the chart.
	const start = mondayOf(first) < from ? from : mondayOf(first);
	const count = daysBetween(start, monday) / 7 + 1;
	const weeks = Array.from({ length: count }, (_, index) => {
		const week = addDays(start, 7 * index);
		const next = addDays(week, 7);
		return {
			x: (index + 0.5) / count,
			count: done.filter((fact) => fact.day >= week && fact.day < next).length,
		};
	});
	const most = Math.max(...weeks.map((week) => week.count));
	const current = weeks[weeks.length - 1].count;
	const total = weeks.reduce((sum, week) => sum + week.count, 0);
	return {
		id: "sessions",
		target: "sessions",
		label: "Séances cette semaine",
		value: String(current),
		unit: null,
		when: weeks.length === 1 ? "Depuis lundi" : `Sur ${weeks.length} semaines`,
		span: weeks.length === 1 ? "" : `${total} au total`,
		chart: {
			kind: "bars",
			bars: weeks.map((week) => ({ x: week.x, y: week.count / most })),
		},
		spoken: `Séances : ${current} cette semaine ; sur ${plural(weeks.length, "semaine")} : ${total} au total.`,
	};
}

/** The cells of the card, four at most; empty when nothing was noted or done lately */
export function homeMetrics(source: MetricsSource): Metric[] {
	const sessions = sessionsMetric(source.facts, source.today);
	const room = MAX_METRICS - (sessions ? 1 : 0);
	const metrics = candidates(source)
		.flatMap(
			(indicator) =>
				indicatorMetric(indicator, source.entries, source.today) ?? [],
		)
		.slice(0, room);
	return sessions ? [...metrics, sessions] : metrics;
}
