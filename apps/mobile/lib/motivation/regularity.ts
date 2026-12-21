// Adaptive regularity: how constant the user is against what their plan expects, not against "a
// session every day". A day is complete when the days done n times a day reached their count and every
// daily indicator was noted; a week is complete when the days done n times a week reached their target
// and every weekly indicator was noted. A day or a week that expects nothing is neither complete nor
// missed: it is skipped. While a watch rule holds, no streak is ever shown: only the facts ("18 jours
// actifs sur 30"). Pure, unit-tested with `npm test`.
import { addDays, dayKeyOf, dayRange, mondayOf } from "../journal/dates.ts";
import { isOptional, type Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import { weekTarget } from "../pathway/cadence.ts";
import { plural } from "../pathway/explain.ts";
import type { ActiveDay, DayKey, SessionFact } from "../pathway/model.ts";
import { activeDayCount, type DayStatus } from "../pathway/streaks.ts";

/** How far back the counts look */
export const REGULARITY_WINDOW = 30;

/** What one day or one week expected and what was done of it, each unit capped at its target */
export type Expectation = {
	/** Sessions and journal values expected */
	expected: number;
	done: number;
	/** Something was expected and everything was done */
	complete: boolean;
};

export type RegularityIndicator = Pick<
	Indicator,
	"id" | "cadence" | "archived_at"
> & {
	/** When the indicator was created: nothing is expected of it before that day */
	created_at?: string | null;
	/** A group « … · facultatif » holds details: never expected */
	group_name?: string | null;
};

export type RegularityInput = {
	today: DayKey;
	/** The program days expected now (activeDays), activeSince their first expected day */
	days: ActiveDay[];
	sessions: SessionFact[];
	indicators: RegularityIndicator[];
	entries: Entry[];
	/** dayStatuses over the window at least: the active days */
	statuses: DayStatus[];
	/** A watch rule of a followed pathway holds: no streak is shown */
	watch: boolean;
};

export type Regularity = {
	/** What today expects: the days done n times a day and the daily journal; null when nothing */
	today: Expectation | null;
	/** What this week expects: the days done n times a week and the weekly journal; null when nothing */
	week: Expectation | null;
	/** Complete days in a row, today counted once complete; 0 while a watch rule holds */
	dayStreak: number;
	/** Complete weeks in a row, this week counted once complete; 0 while a watch rule holds */
	weekStreak: number;
	/** Complete days among the days that expected something, over the last 30 */
	completeDays: number;
	expectedDays: number;
	/** Days with a done session or a daily value, over the last 30 */
	activeDays: number;
	watch: boolean;
};

const createdOn = (indicator: RegularityIndicator): DayKey | null =>
	indicator.created_at ? dayKeyOf(new Date(indicator.created_at)) : null;

const expectedFrom = (since: DayKey | null, day: DayKey) =>
	since === null || since <= day;

/**
 * The program days with the first day they are expected: their activeSince, or the day their program
 * was created when that is later. Nothing is expected of a day before its program existed.
 */
export function withProgramStart(
	days: ActiveDay[],
	programs: { id: string; created_at?: string | null }[],
): ActiveDay[] {
	const created = new Map(
		programs.flatMap((program) =>
			program.created_at
				? [[program.id, dayKeyOf(new Date(program.created_at))] as const]
				: [],
		),
	);
	return days.map((day) => {
		const start = created.get(day.programId);
		if (!start || (day.activeSince !== null && day.activeSince >= start)) {
			return day;
		}
		return { ...day, activeSince: start };
	});
}

type Facts = {
	doneOn: Map<string, number>;
	entryKeys: Set<string>;
};

function factsOf(sessions: SessionFact[], entries: Entry[]): Facts {
	const doneOn = new Map<string, number>();
	for (const session of sessions) {
		if (!session.done || session.programDayId === null) continue;
		const key = `${session.programDayId}|${session.day}`;
		doneOn.set(key, (doneOn.get(key) ?? 0) + 1);
	}
	return {
		doneOn,
		entryKeys: new Set(
			entries.map((entry) => `${entry.indicator_id}|${entry.entry_date}`),
		),
	};
}

const expectation = (expected: number, done: number): Expectation | null =>
	expected === 0 ? null : { expected, done, complete: done >= expected };

/** What a day expected: each day done n times a day, and each daily indicator */
export function dayExpectation(
	day: DayKey,
	days: ActiveDay[],
	indicators: RegularityIndicator[],
	facts: Facts,
): Expectation | null {
	let expected = 0;
	let done = 0;
	for (const item of days) {
		if (item.cadence !== "per_day" || item.count === null) continue;
		if (!expectedFrom(item.activeSince, day)) continue;
		expected += item.count;
		done += Math.min(facts.doneOn.get(`${item.id}|${day}`) ?? 0, item.count);
	}
	for (const indicator of indicators) {
		if (indicator.cadence !== "daily" || indicator.archived_at !== null) {
			continue;
		}
		if (isOptional(indicator)) continue;
		if (!expectedFrom(createdOn(indicator), day)) continue;
		expected += 1;
		if (facts.entryKeys.has(`${indicator.id}|${day}`)) done += 1;
	}
	return expectation(expected, done);
}

/**
 * What the week of `monday` expected up to `last`: each day done n times a week (its share when it
 * started during the week), and each weekly indicator, noted on the Monday
 */
export function weekExpectation(
	monday: DayKey,
	last: DayKey,
	days: ActiveDay[],
	indicators: RegularityIndicator[],
	facts: Facts,
): Expectation | null {
	const sunday = addDays(monday, 6);
	let expected = 0;
	let done = 0;
	for (const item of days) {
		if (item.cadence !== "per_week" || item.count === null) continue;
		if (!expectedFrom(item.activeSince, sunday)) continue;
		const target = weekTarget(item.count, item.activeSince, monday);
		let inWeek = 0;
		for (const key of dayRange(monday, last)) {
			inWeek += facts.doneOn.get(`${item.id}|${key}`) ?? 0;
		}
		expected += target;
		done += Math.min(inWeek, target);
	}
	for (const indicator of indicators) {
		if (indicator.cadence !== "weekly" || indicator.archived_at !== null) {
			continue;
		}
		if (isOptional(indicator)) continue;
		if (!expectedFrom(createdOn(indicator), sunday)) continue;
		expected += 1;
		if (facts.entryKeys.has(`${indicator.id}|${monday}`)) done += 1;
	}
	return expectation(expected, done);
}

/**
 * Units complete in a row, going back from `first` by `step` days: a unit that expects nothing is
 * skipped, the first one is only counted once complete (today, this week), the next ones until one is
 * not. Stops after `limit` units.
 */
function run(
	first: DayKey,
	step: number,
	limit: number,
	of: (key: DayKey) => Expectation | null,
): number {
	let count = 0;
	for (let index = 0; index < limit; index += 1) {
		const key = addDays(first, -step * index);
		const value = of(key);
		if (value === null) continue;
		if (!value.complete) {
			if (index === 0) continue;
			break;
		}
		count += 1;
	}
	return count;
}

export function regularity(input: RegularityInput): Regularity {
	const facts = factsOf(input.sessions, input.entries);
	const today = input.today;
	const monday = mondayOf(today);
	const ofDay = (day: DayKey) =>
		dayExpectation(day, input.days, input.indicators, facts);
	const ofWeek = (week: DayKey) => {
		const sunday = addDays(week, 6);
		return weekExpectation(
			week,
			sunday < today ? sunday : today,
			input.days,
			input.indicators,
			facts,
		);
	};

	const window = dayRange(addDays(today, -(REGULARITY_WINDOW - 1)), today);
	// Today is not over: it counts once complete, and is never missed
	const counted = window
		.map((day) => ({ day, value: ofDay(day) }))
		.filter(
			(item) =>
				item.value !== null && (item.day !== today || item.value.complete),
		);
	// A year back at most, as the statuses the screens read
	const dayLimit = 366;
	const weekLimit = 53;
	return {
		today: ofDay(today),
		week: ofWeek(monday),
		dayStreak: input.watch ? 0 : run(today, 1, dayLimit, ofDay),
		weekStreak: input.watch ? 0 : run(monday, 7, weekLimit, ofWeek),
		completeDays: counted.filter((item) => item.value?.complete).length,
		expectedDays: counted.length,
		activeDays: activeDayCount(input.statuses, today, REGULARITY_WINDOW),
		watch: input.watch,
	};
}

/** Whether a watch rule of a followed pathway holds (StageEvaluation.watch) */
export function watchHolds(
	pathways: {
		overview: { evaluation: { watch: { status: string }[] } | null };
	}[],
): boolean {
	return pathways.some((item) =>
		(item.overview.evaluation?.watch ?? []).some(
			(result) => result.status === "met",
		),
	);
}

/**
 * The sentences of the regularity, most telling first. While a watch rule holds: only the facts, never
 * a streak. A day or a week that is not complete yet reads as what is done so far, never as a miss.
 */
export function regularityLines(value: Regularity): string[] {
	const lines: string[] = [];
	const today = value.today;
	const week = value.week;
	if (today) {
		if (today.complete) lines.push("Journée complète");
		else lines.push(`Aujourd’hui : ${today.done} sur ${today.expected}`);
	}
	if (week) {
		const counts = `${week.done} sur ${week.expected} cette semaine`;
		lines.push(week.complete ? `Semaine complète · ${counts}` : counts);
	}
	if (!value.watch) {
		if (value.dayStreak >= 2) {
			lines.push(`${value.dayStreak} journées complètes d’affilée`);
		}
		if (value.weekStreak >= 2) {
			lines.push(`${value.weekStreak} semaines complètes d’affilée`);
		}
	}
	if (value.expectedDays > 0 && !value.watch) {
		lines.push(
			`Sur 30 jours : ${plural(value.completeDays, "journée complète", "journées complètes")} sur ${value.expectedDays} attendue${value.expectedDays > 1 ? "s" : ""}`,
		);
	}
	lines.push(
		`${plural(value.activeDays, "jour actif", "jours actifs")} sur ${REGULARITY_WINDOW}`,
	);
	return lines;
}
