// What is due today: the program days with a cadence, how many of their sessions are done today or
// this week, and when a day with a minimum delay is available again. Free days are not listed: the
// home screen suggests the program's next day for them. Pure, unit-tested with `npm test`.
import { addDays, daysBetween, dayKeyOf, mondayOf } from "../journal/dates.ts";
import type { ActiveDay, DayKey, SessionFact } from "./model.ts";

const HOUR_MS = 60 * 60 * 1000;

export type DueStatus = "due" | "done" | "waiting" | "week_done";

export type DueItem = {
	dayId: string;
	name: string;
	programName: string;
	cadence: "per_day" | "per_week";
	status: DueStatus;
	/** Done sessions of the day today, and how many are expected (per_day) */
	doneToday: number;
	targetToday: number | null;
	/** Done sessions this week, Monday to Sunday, and how many are expected (per_week) */
	doneWeek: number;
	targetWeek: number | null;
	/** When the minimum delay since the last done session ends, in ms; null when not waiting */
	availableAt: number | null;
	/** A session of the day started today and not finished: resume it rather than start another */
	inProgressId: string | null;
};

/**
 * Sessions expected in the week of `day` for a day done `count` times a week. A day that became
 * active during the week expects its share of the week, rounded up.
 */
export function weekTarget(
	count: number,
	activeSince: DayKey | null,
	day: DayKey,
): number {
	const monday = mondayOf(day);
	if (activeSince === null || activeSince <= monday) return count;
	const activeDaysInWeek = Math.max(
		0,
		daysBetween(activeSince, addDays(monday, 6)) + 1,
	);
	return Math.min(count, Math.ceil((count * activeDaysInWeek) / 7));
}

/** The program days with a cadence, as due, done, waiting for their delay, or done for the week */
export function dueToday(
	days: ActiveDay[],
	sessions: SessionFact[],
	now: Date,
): DueItem[] {
	const today = dayKeyOf(now);
	const monday = mondayOf(today);
	const items: DueItem[] = [];
	for (const day of days) {
		if (day.cadence === "free" || day.count === null) continue;
		if (day.activeSince !== null && day.activeSince > today) continue;
		const own = sessions.filter((session) => session.programDayId === day.id);
		const done = own.filter((session) => session.done);
		const doneToday = done.filter((session) => session.day === today).length;
		const doneWeek = done.filter(
			(session) => session.day >= monday && session.day <= today,
		).length;
		const inProgress = own
			.filter((session) => !session.done && session.day === today)
			.sort((a, b) => b.at - a.at)[0];

		const perDay = day.cadence === "per_day";
		const targetToday = perDay ? day.count : null;
		const targetWeek = perDay
			? null
			: weekTarget(day.count, day.activeSince, today);

		let status: DueStatus = "due";
		let availableAt: number | null = null;
		if (perDay && doneToday >= day.count) status = "done";
		else if (!perDay && doneWeek >= (targetWeek as number)) {
			status = "week_done";
		} else if (day.minGapHours !== null && done.length > 0) {
			const last = Math.max(...done.map((session) => session.at));
			// Real hours, not calendar days: 48 h after 22:00 is 22:00 two days later
			const end = last + day.minGapHours * HOUR_MS;
			if (end > now.getTime()) {
				status = "waiting";
				availableAt = end;
			}
		}

		items.push({
			dayId: day.id,
			name: day.name,
			programName: day.programName,
			cadence: day.cadence,
			status,
			doneToday,
			targetToday,
			doneWeek,
			targetWeek,
			availableAt,
			inProgressId: inProgress?.id ?? null,
		});
	}
	return items;
}

/** A day's cadence in words: "Libre", "2 fois par jour", "3 fois par semaine, 48 h entre deux" */
export function cadenceText(
	cadence: ActiveDay["cadence"],
	count: number | null,
	minGapHours: number | null,
): string {
	const base =
		cadence === "free" || count === null
			? "Libre"
			: `${count} fois par ${cadence === "per_day" ? "jour" : "semaine"}`;
	return minGapHours === null ? base : `${base}, ${minGapHours} h entre deux`;
}

const WEEKDAYS = [
	"dimanche",
	"lundi",
	"mardi",
	"mercredi",
	"jeudi",
	"vendredi",
	"samedi",
];

/** "18 h 30", "9 h" */
export function clockText(date: Date): string {
	const minutes = date.getMinutes();
	return minutes === 0
		? `${date.getHours()} h`
		: `${date.getHours()} h ${String(minutes).padStart(2, "0")}`;
}

/**
 * When a waiting day is available again, in the device's time: "à 18 h 30" today, "demain à 9 h",
 * "jeudi à 9 h" within the week, "le 12/06 à 9 h" beyond.
 */
export function availabilityText(at: number, now: Date): string {
	const date = new Date(at);
	const days = daysBetween(dayKeyOf(now), dayKeyOf(date));
	const clock = clockText(date);
	if (days <= 0) return `à ${clock}`;
	if (days === 1) return `demain à ${clock}`;
	if (days < 7) return `${WEEKDAYS[date.getDay()]} à ${clock}`;
	const dayOfMonth = String(date.getDate()).padStart(2, "0");
	const month = String(date.getMonth() + 1).padStart(2, "0");
	return `le ${dayOfMonth}/${month} à ${clock}`;
}

/**
 * The ring of the day: one segment per session expected today (per_day days), and one for the
 * journal once every indicator has a value. Weekly days have their own bar and stay out of it.
 */
export function dayRing(
	items: DueItem[],
	journal: { filled: number; total: number },
): { done: number; total: number } {
	let done = 0;
	let total = 0;
	for (const item of items) {
		if (item.targetToday === null) continue;
		total += item.targetToday;
		done += Math.min(item.doneToday, item.targetToday);
	}
	if (journal.total > 0) {
		total += 1;
		if (journal.filled >= journal.total) done += 1;
	}
	return { done, total };
}
