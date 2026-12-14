// What the charts of the journal show: the points of a curve, the average of the last days compared
// to the days before, yes days per week, and how often each choice was picked. A day without a value
// is absent everywhere: it never counts as a zero. Pure, unit-tested with `npm test`.
import { addDays, mondayOf } from "./dates.ts";
import type { Indicator } from "./indicators.ts";
import { choicesOf, type Entry } from "./values.ts";

export type Point = { date: string; value: number };

/** The numeric values of one indicator from `from` (null: all of them), oldest first */
export function seriesOf(
	entries: Entry[],
	indicatorId: string,
	from: string | null,
): Point[] {
	return entries
		.filter(
			(entry) =>
				entry.indicator_id === indicatorId &&
				entry.value_number !== null &&
				(from === null || entry.entry_date >= from),
		)
		.map((entry) => ({
			date: entry.entry_date,
			value: entry.value_number as number,
		}))
		.sort((a, b) => a.date.localeCompare(b.date));
}

/** Mean of the values, null when there is none */
export function average(values: number[]): number | null {
	if (values.length === 0) return null;
	return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export type Comparison = {
	/** Average of the last `days` days, today included; null without a value */
	current: number | null;
	/** Average of the `days` days before those */
	previous: number | null;
	currentCount: number;
	previousCount: number;
	/** current - previous, null when either is missing */
	delta: number | null;
};

/**
 * The average of the last `days` days (7 by default: today and the six days before) compared to the
 * `days` days before them. Averages are over the days that have a value.
 */
export function compareWindows(
	points: Point[],
	today: string,
	days = 7,
): Comparison {
	const currentFrom = addDays(today, -(days - 1));
	const previousFrom = addDays(currentFrom, -days);
	const current = points
		.filter((point) => point.date >= currentFrom && point.date <= today)
		.map((point) => point.value);
	const previous = points
		.filter((point) => point.date >= previousFrom && point.date < currentFrom)
		.map((point) => point.value);
	const currentAverage = average(current);
	const previousAverage = average(previous);
	return {
		current: currentAverage,
		previous: previousAverage,
		currentCount: current.length,
		previousCount: previous.length,
		delta:
			currentAverage !== null && previousAverage !== null
				? currentAverage - previousAverage
				: null,
	};
}

export type StartComparison = {
	/** Average of the last `days` days, today included; null without a value */
	current: number | null;
	/** Average of the first values noted before those days; null without any */
	start: number | null;
	/** Days of the first and last of those first values */
	startFrom: string | null;
	startTo: string | null;
	/** current - start, null when either is missing */
	delta: number | null;
};

/**
 * The average of the last `days` days compared to the beginning: the first `count` values noted (not
 * the first calendar days, which may have none), all before the last `days` days. A weekly indicator
 * compares 28 days to its first 4 values.
 */
export function compareToStart(
	points: Point[],
	today: string,
	days = 7,
	count = days,
): StartComparison {
	const currentFrom = addDays(today, -(days - 1));
	const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
	const current = average(
		sorted
			.filter((point) => point.date >= currentFrom && point.date <= today)
			.map((point) => point.value),
	);
	const first = sorted
		.filter((point) => point.date < currentFrom)
		.slice(0, count);
	const start = average(first.map((point) => point.value));
	return {
		current,
		start,
		startFrom: first[0]?.date ?? null,
		startTo: first[first.length - 1]?.date ?? null,
		delta: current !== null && start !== null ? current - start : null,
	};
}

export type Trend = {
	direction: "up" | "down" | "flat";
	/** good / bad follow the indicator's direction; neutral when it has none or nothing moved */
	tone: "good" | "bad" | "neutral";
};

/** Where an average went and whether that is good news; a move under 0.05 is flat */
export function trendOf(
	delta: number | null,
	lowerIsBetter: Indicator["lower_is_better"],
): Trend | null {
	if (delta === null) return null;
	if (Math.abs(delta) < 0.05) return { direction: "flat", tone: "neutral" };
	const direction = delta > 0 ? "up" : "down";
	if (lowerIsBetter === null) return { direction, tone: "neutral" };
	const good = lowerIsBetter ? delta < 0 : delta > 0;
	return { direction, tone: good ? "good" : "bad" };
}

export type WeekCount = {
	/** Monday of the week */
	week: string;
	/** Days answered yes */
	yes: number;
	/** Days answered at all */
	answered: number;
};

/**
 * For a yes / no indicator: per week from `from` to `to`, how many days were answered yes ("4 jours
 * sur 7"). Weeks without any answer are listed with zeros; values are 1 for yes, 0 for no.
 */
export function yesDaysByWeek(
	points: Point[],
	from: string,
	to: string,
): WeekCount[] {
	const weeks: WeekCount[] = [];
	for (let week = mondayOf(from); week <= to; week = addDays(week, 7)) {
		const sunday = addDays(week, 6);
		const inWeek = points.filter(
			(point) => point.date >= week && point.date <= sunday,
		);
		weeks.push({
			week,
			yes: inWeek.filter((point) => point.value === 1).length,
			answered: inWeek.length,
		});
	}
	return weeks;
}

export type ChoiceShare = { choice: string; count: number; share: number };

/**
 * For a choice indicator: how many times each choice was picked from `from`, in the order of the
 * indicator's choices. A value picked before its choice was removed is listed after them. Each choice
 * of a multiple choice counts; the shares are of the days noted, so they may add up past 100 %.
 */
export function choiceDistribution(
	entries: Entry[],
	indicator: Pick<Indicator, "id" | "choices">,
	from: string | null,
): ChoiceShare[] {
	const counts = new Map<string, number>(
		indicator.choices.map((choice) => [choice, 0]),
	);
	let total = 0;
	// A multiple choice counts each choice ticked; the share is of the days noted
	for (const entry of entries) {
		const picked = entry.indicator_id === indicator.id ? choicesOf(entry) : [];
		if (picked.length === 0) continue;
		if (from !== null && entry.entry_date < from) continue;
		for (const choice of picked) {
			counts.set(choice, (counts.get(choice) ?? 0) + 1);
		}
		total += 1;
	}
	return [...counts].map(([choice, count]) => ({
		choice,
		count,
		share: total === 0 ? 0 : count / total,
	}));
}
