// What the home screen shows, split the way the user reads it: what is due every day (the program days
// done n times a day, and the journal), what is due this week (the days done n times a week), and the
// next day of the active program for its days without a cadence. With the sentences of its rows. Pure,
// unit-tested with `npm test`.
import { addDays, mondayOf } from "../journal/dates.ts";
import { nextProgramDay, type RotationSession } from "../program/rotation.ts";
import { availabilityText, type DueItem } from "./cadence.ts";
import { plural, stageSummaryText } from "./explain.ts";
import type { ActiveDay, DayKey } from "./model.ts";
import type { PathwayState } from "./position.ts";
import { activeDayCount, streak, type DayStatus } from "./streaks.ts";

export type JournalProgress = { filled: number; total: number };

export type HomePlan = {
	/** The days done n times a day, in the programs' order */
	daily: DueItem[];
	/** The days done n times a week: never counted in today's rows */
	weekly: DueItem[];
	/** The journal's row; null without an indicator */
	journal: JournalProgress | null;
	/** The rows of « Aujourd’hui » (daily days and the journal), and how many of them are done */
	today: { done: number; total: number };
	/** The active program's next day among its days without a cadence; null when it has none */
	next: ActiveDay | null;
};

/** A daily day is done once today's sessions reach its count; the journal once every indicator is noted */
export const isDayDone = (item: DueItem) =>
	item.status === "done" || item.status === "week_done";
export const isJournalDone = (journal: JournalProgress) =>
	journal.total > 0 && journal.filled >= journal.total;

export function homePlan(input: {
	/** activeDays: the program days expected now */
	days: ActiveDay[];
	/** dueToday of those days */
	items: DueItem[];
	activeProgramId: string | null;
	/** The sessions the rotation reads (rows of useSessionsRange fit) */
	sessions: RotationSession[];
	journal: JournalProgress | null;
}): HomePlan {
	const daily = input.items.filter((item) => item.cadence === "per_day");
	const weekly = input.items.filter((item) => item.cadence === "per_week");
	const journal =
		input.journal && input.journal.total > 0 ? input.journal : null;
	const done =
		daily.filter(isDayDone).length +
		(journal && isJournalDone(journal) ? 1 : 0);
	const total = daily.length + (journal ? 1 : 0);

	// activeDays keeps the days in their program's order: that order is the rotation's
	const free = input.days.filter(
		(day) => day.programId === input.activeProgramId && day.cadence === "free",
	);
	const nextId = nextProgramDay(
		free.map((day, position) => ({ id: day.id, position })),
		input.sessions,
	);
	return {
		daily,
		weekly,
		journal,
		today: { done, total },
		next: free.find((day) => day.id === nextId) ?? null,
	};
}

/** A program as the home screen reads it: its days and how many slots each holds (usePrograms fits) */
type ProgramContent = {
	archived_at?: string | null;
	program_days: { slots?: { count: number }[] }[];
};

/**
 * Nothing to follow yet, as on a brand-new account: no exercise in any program not archived (sign-up
 * creates an empty day), no session, no indicator, no pathway. The home screen then says what to do
 * first rather than show empty sections.
 */
export function isEmptyHome(input: {
	programs: ProgramContent[];
	sessionCount: number;
	indicatorCount: number;
	pathwayCount: number;
}): boolean {
	const hasExercises = input.programs.some(
		(program) =>
			!program.archived_at &&
			program.program_days.some((day) =>
				(day.slots ?? []).some((slots) => slots.count > 0),
			),
	);
	return (
		!hasExercises &&
		input.sessionCount === 0 &&
		input.indicatorCount === 0 &&
		input.pathwayCount === 0
	);
}

/** The label of « Aujourd’hui »: "Aujourd’hui · 1 sur 2", "Aujourd’hui · tout est fait" */
export function todayLabel(today: { done: number; total: number }): string {
	if (today.total === 0) return "Aujourd’hui";
	return today.done >= today.total
		? "Aujourd’hui · tout est fait"
		: `Aujourd’hui · ${today.done} sur ${today.total}`;
}

/** "disponible à 16 h 30", the hour kept on one line: "8 h 30" never breaks */
function availableText(at: number, now: Date): string {
	const text = availabilityText(at, now)
		.replace(/(\d) h/g, "$1\u00a0h")
		.replace(/h (\d)/g, "h\u00a0$1");
	return `disponible ${text}`;
}

/**
 * The names shared by several rows of the home screen: those rows also show their program, since two
 * programs can each have a day of the same name
 */
export function sharedNames(
	plan: Pick<HomePlan, "daily" | "weekly" | "next">,
): Set<string> {
	const names = [...plan.daily, ...plan.weekly].map((item) => item.name);
	if (plan.next) names.push(plan.next.name);
	return new Set(names.filter((name, index) => names.indexOf(name) !== index));
}

/** A daily day in words: "Tous les jours", "2 fois par jour · 1 faite", "… · disponible à 16 h" */
export function dailyText(item: DueItem, now: Date): string {
	const parts = [
		item.count === 1 ? "Tous les jours" : `${item.count} fois par jour`,
	];
	if (item.count > 1 && item.doneToday > 0) {
		parts.push(`${item.doneToday} faite${item.doneToday > 1 ? "s" : ""}`);
	}
	if (item.status === "waiting" && item.availableAt !== null) {
		parts.push(availableText(item.availableAt, now));
	}
	return parts.join(" · ");
}

/**
 * A weekly day in words: "2 fois par semaine · quand tu veux", "… · disponible demain à 9 h",
 * "… · fait cette semaine"
 */
export function weeklyText(item: DueItem, now: Date): string {
	const base = `${item.count} fois par semaine`;
	if (item.status === "week_done") return `${base} · fait cette semaine`;
	if (item.status === "waiting" && item.availableAt !== null) {
		return `${base} · ${availableText(item.availableAt, now)}`;
	}
	return `${base} · quand tu veux`;
}

/** The dots of a weekly day: one per session expected this week, the first `done` filled */
export function weekDots(item: DueItem): { done: number; total: number } {
	const total = item.targetWeek ?? item.count;
	return { done: Math.min(item.doneWeek, total), total };
}

/** "1 séance faite sur 2 cette semaine", for a screen reader */
export function weekDotsLabel(item: DueItem): string {
	const dots = weekDots(item);
	return `${dots.done} séance${dots.done > 1 ? "s" : ""} faite${dots.done > 1 ? "s" : ""} sur ${dots.total} cette semaine`;
}

/** The journal's row: "3 indicateurs à noter", "1 sur 3 renseigné" */
export function journalText(journal: JournalProgress): string {
	if (journal.filled === 0)
		return `${plural(journal.total, "indicateur")} à noter`;
	return `${journal.filled} sur ${journal.total} renseigné${journal.filled > 1 ? "s" : ""}`;
}

/**
 * The current stage in one line: "Jour 2 sur environ 21 · 1 critère sur 3 rempli". The indicative
 * length only when the stage has one, the criteria only when it has some.
 */
export function stageLineText(
	state: Pick<PathwayState, "daysInStage">,
	expectedDays: number | null,
	evaluation: { met: number; total: number } | null,
): string {
	const parts: string[] = [];
	if (state.daysInStage !== null) {
		parts.push(
			expectedDays
				? `Jour ${state.daysInStage} sur environ ${expectedDays}`
				: `Jour ${state.daysInStage}`,
		);
	}
	if (evaluation && evaluation.total > 0) {
		parts.push(stageSummaryText(evaluation.met, evaluation.total));
	}
	return parts.join(" · ");
}

/** The seven days of the week of `today`, Monday to Sunday */
export function weekDays(today: DayKey): DayKey[] {
	const monday = mondayOf(today);
	return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/**
 * The sentence under the week: the streak with the active days of the last 30 when it is two days or
 * more, else the active days of the week so far. Never a reproach for an empty week.
 */
export function regularityText(statuses: DayStatus[], today: DayKey): string {
	const activeDays = (count: number) =>
		`${plural(count, "jour")} actif${count > 1 ? "s" : ""}`;
	const current = streak(statuses, today).current;
	if (current >= 2) {
		return `Série de ${current} jours · ${activeDays(activeDayCount(statuses, today, 30))} sur 30`;
	}
	const monday = mondayOf(today);
	const week = statuses.filter(
		(status) => status.active && status.day >= monday && status.day <= today,
	).length;
	if (week === 0) return "Pas encore de jour actif cette semaine";
	return `${activeDays(week)} cette semaine`;
}
