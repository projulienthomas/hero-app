// Active days, streaks and adherence: what the home screen and the day-by-day view show to follow
// regularity. An active day has at least one done session or one daily value in the journal. A day
// without anything is never a failure: a streak counts up to yesterday until today is over, and it
// is always shown with the number of active days over the last 30. Pure, unit-tested with `npm test`.
import { addDays, dayRange, mondayOf } from "../journal/dates.ts";
import {
	askedIndicators,
	isOptional,
	type Indicator,
} from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { ActiveDay, DayKey, SessionFact } from "./model.ts";

export type DayStatus = {
	day: DayKey;
	sessionsDone: number;
	/** Indicators still entered that have a value for the day (a weekly one: on its Monday) */
	journalFilled: number;
	journalTotal: number;
	active: boolean;
};

/** One status per day from `from` to `to`, both included */
export function dayStatuses(
	from: DayKey,
	to: DayKey,
	sessions: SessionFact[],
	indicators: (Pick<Indicator, "id" | "cadence" | "archived_at"> &
		Pick<
			Partial<Indicator>,
			"ask_after_program_day_id" | "ask_if_indicator_id" | "group_name"
		>)[],
	entries: Entry[],
): DayStatus[] {
	const current = indicators.filter(
		(indicator) => indicator.archived_at === null,
	);
	const daily = new Set(
		indicators
			.filter((indicator) => indicator.cadence === "daily")
			.map((indicator) => indicator.id),
	);
	const sessionsByDay = new Map<DayKey, number>();
	for (const session of sessions) {
		if (!session.done) continue;
		sessionsByDay.set(session.day, (sessionsByDay.get(session.day) ?? 0) + 1);
	}
	const entryKeys = new Set(
		entries.map((entry) => `${entry.indicator_id}|${entry.entry_date}`),
	);
	// A daily value makes a day active, archived indicators included: the day was noted
	const dailyValueDays = new Set(
		entries
			.filter((entry) => daily.has(entry.indicator_id))
			.map((entry) => entry.entry_date),
	);

	return dayRange(from, to).map((day) => {
		const sessionsDone = sessionsByDay.get(day) ?? 0;
		// An indicator with a condition counts only on the days it is asked
		// An optional one is never missing
		const asked = askedIndicators(current, day, { sessions, entries }).filter(
			(indicator) => !isOptional(indicator),
		);
		const journalFilled = asked.filter((indicator) =>
			entryKeys.has(
				`${indicator.id}|${indicator.cadence === "weekly" ? mondayOf(day) : day}`,
			),
		).length;
		return {
			day,
			sessionsDone,
			journalFilled,
			journalTotal: asked.length,
			active: sessionsDone > 0 || dailyValueDays.has(day),
		};
	});
}

/**
 * The current streak of active days and the best one in the statuses given. Today counts once it is
 * active; until then the streak runs up to yesterday and is not broken.
 */
export function streak(
	statuses: DayStatus[],
	today: DayKey,
): { current: number; includesToday: boolean; best: number } {
	const active = new Set(
		statuses.filter((status) => status.active).map((status) => status.day),
	);
	const includesToday = active.has(today);
	let current = 0;
	for (
		let day = includesToday ? today : addDays(today, -1);
		active.has(day);
		day = addDays(day, -1)
	) {
		current += 1;
	}
	let best = 0;
	let run = 0;
	let previous: DayKey | null = null;
	for (const status of [...statuses].sort((a, b) =>
		a.day.localeCompare(b.day),
	)) {
		if (status.day > today) break;
		const follows = previous !== null && addDays(previous, 1) === status.day;
		run = status.active ? (follows ? run + 1 : 1) : 0;
		previous = status.day;
		best = Math.max(best, run);
	}
	return { current, includesToday, best: Math.max(best, current) };
}

/** Active days among the `window` days ending today ("24 jours actifs sur 30") */
export function activeDayCount(
	statuses: DayStatus[],
	today: DayKey,
	window: number,
): number {
	const from = addDays(today, -(window - 1));
	return statuses.filter(
		(status) => status.active && status.day >= from && status.day <= today,
	).length;
}

/** Active days of each of the `weeks` weeks ending with the week of today, oldest first */
export function weeklyActiveDays(
	statuses: DayStatus[],
	today: DayKey,
	weeks: number,
): { week: DayKey; active: number; days: number }[] {
	const thisMonday = mondayOf(today);
	return Array.from({ length: weeks }, (_, index) => {
		const week = addDays(thisMonday, -7 * (weeks - 1 - index));
		const sunday = addDays(week, 6);
		const last = sunday < today ? sunday : today;
		return {
			week,
			active: statuses.filter(
				(status) => status.active && status.day >= week && status.day <= last,
			).length,
			// Days of the week elapsed so far: 7, or fewer for the current week
			days: dayRange(week, last).length,
		};
	});
}

/**
 * How many of the sessions a day expected from `from` to `to` were done. A day with more sessions
 * than expected never makes up for another: each day (per_day) or week (per_week) is capped at its
 * target, and a week cut by the range or started late expects its share. rate is null when nothing
 * was expected.
 */
export function adherence(
	day: ActiveDay,
	sessions: SessionFact[],
	from: DayKey,
	to: DayKey,
): { done: number; expected: number; rate: number | null } {
	const start =
		day.activeSince !== null && day.activeSince > from ? day.activeSince : from;
	let done = 0;
	let expected = 0;
	if (day.cadence !== "free" && day.count !== null && start <= to) {
		const count = day.count;
		const doneOn = new Map<DayKey, number>();
		for (const session of sessions) {
			if (!session.done || session.programDayId !== day.id) continue;
			doneOn.set(session.day, (doneOn.get(session.day) ?? 0) + 1);
		}
		if (day.cadence === "per_day") {
			for (const key of dayRange(start, to)) {
				expected += count;
				done += Math.min(doneOn.get(key) ?? 0, count);
			}
		} else {
			for (let week = mondayOf(start); week <= to; week = addDays(week, 7)) {
				const first = week < start ? start : week;
				const sunday = addDays(week, 6);
				const last = sunday < to ? sunday : to;
				// A week cut by the range expects its share, rounded up, as a week started late does
				const share = dayRange(first, last).length;
				const target = Math.min(count, Math.ceil((count * share) / 7));
				let inWeek = 0;
				for (const key of dayRange(first, last)) inWeek += doneOn.get(key) ?? 0;
				expected += target;
				done += Math.min(inWeek, target);
			}
		}
	}
	return { done, expected, rate: expected === 0 ? null : done / expected };
}
