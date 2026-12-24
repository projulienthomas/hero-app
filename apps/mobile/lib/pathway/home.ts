// What « Aujourd’hui » shows: where the user is in the program (« Phase 1 sur 4 · semaine 2 »), the one
// thing to do now, what comes after it today, what can also be done, and what is already done. With the
// sentences of its rows. Pure, unit-tested with `npm test`.
import { addDays, dayKeyOf, daysBetween, mondayOf } from "../journal/dates.ts";
import { nextProgramDay, type RotationSession } from "../program/rotation.ts";
import { availabilityText, type DueItem } from "./cadence.ts";
import { plural } from "./explain.ts";
import type { ActiveDay, DayKey, Stage } from "./model.ts";
import type { PathwayState } from "./position.ts";
import { stageWord } from "./start.ts";
import { activeDayCount, streak, type DayStatus } from "./streaks.ts";

/** When a part of the journal is noted: on waking, in the evening, or whenever for an undivided one */
export type JournalMoment = "morning" | "evening" | "day";
export type JournalProgress = {
	moment: JournalMoment;
	filled: number;
	total: number;
};

/** The morning's questions come first until noon; the evening's wait for 6 pm */
export const MORNING_END_HOUR = 12;
export const EVENING_START_HOUR = 18;

/** One thing the user can do */
export type HomeTask =
	/** A session started today and not finished */
	| {
			kind: "resume";
			sessionId: string;
			dayId: string | null;
			name: string;
			startedAt: number;
	  }
	/** A program day with a cadence */
	| { kind: "day"; item: DueItem }
	/** The active program's next day, for its days without a cadence */
	| { kind: "next"; day: ActiveDay }
	| { kind: "journal"; journal: JournalProgress };

/** Something done today */
export type DoneItem =
	| { kind: "session"; sessionId: string; name: string; at: number }
	| { kind: "journal"; moment: JournalMoment };

export type HomeDay = {
	/** The one thing to do now; null when nothing is, or everything left today has to wait */
	now: HomeTask | null;
	/** What is left today after it, in the programs' order, the journal last */
	later: HomeTask[];
	/** What can be done too, without being expected today */
	others: HomeTask[];
	/** What was done today: the sessions in their order, then the parts of the journal */
	done: DoneItem[];
	/** Something was expected today and nothing is left */
	isComplete: boolean;
};

/** A session as the home screen reads it (a row of useSessionsRange fits) */
export type HomeSession = RotationSession & {
	id: string;
	label: string | null;
	is_done: boolean;
	ended_at: string | null;
};

/** What each part of the journal is called */
export const JOURNAL_TITLE: Record<JournalMoment, string> = {
	morning: "Point du matin",
	evening: "Point du soir",
	day: "Journal",
};

export const isJournalDone = (
	journal: Pick<JournalProgress, "filled" | "total">,
) => journal.total > 0 && journal.filled >= journal.total;

/**
 * How many sessions of a day done n times a week are expected by the end of today: its week's target
 * spread evenly over the days it is active, so that « Maintenant » proposes it when it is its turn
 * rather than every day until the week is done.
 */
export function weeklyPace(
	target: number,
	activeSince: DayKey | null,
	today: DayKey,
): number {
	const monday = mondayOf(today);
	const from =
		activeSince !== null && activeSince > monday ? activeSince : monday;
	const length = daysBetween(from, addDays(monday, 6)) + 1;
	return Math.ceil((target * (daysBetween(from, today) + 1)) / length);
}

/** Whether a day with a cadence is still to do today, now or once its minimum delay ends */
function isExpectedToday(
	item: DueItem,
	activeSince: DayKey | null,
	today: DayKey,
): boolean {
	if (item.status === "done" || item.status === "week_done") return false;
	if (
		item.availableAt !== null &&
		dayKeyOf(new Date(item.availableAt)) > today
	) {
		return false;
	}
	if (item.cadence === "per_day") return true;
	return (
		item.doneToday === 0 &&
		item.doneWeek <
			weeklyPace(item.targetWeek ?? item.count, activeSince, today)
	);
}

const isWaiting = (task: HomeTask, now: Date) =>
	(task.kind === "day" && task.item.status === "waiting") ||
	(task.kind === "journal" &&
		task.journal.moment === "evening" &&
		now.getHours() < EVENING_START_HOUR);

const dayIdOf = (task: HomeTask): string | null =>
	task.kind === "day"
		? task.item.dayId
		: task.kind === "next"
			? task.day.id
			: null;

/**
 * The session to resume: the last one started today, unless its program day was done since (a session
 * opened by mistake is not offered again).
 */
function openSession(
	sessions: HomeSession[],
	today: DayKey,
): HomeSession | null {
	const time = (session: HomeSession) =>
		new Date(session.date_session).getTime();
	const ofToday = sessions
		.filter((session) => dayKeyOf(new Date(session.date_session)) === today)
		.sort((a, b) => time(b) - time(a));
	const open = ofToday.find((session) => !session.is_done);
	if (!open) return null;
	const doneSince = ofToday.some(
		(session) =>
			session.is_done &&
			session.program_day_id === open.program_day_id &&
			time(session) >= time(open),
	);
	return doneSince ? null : open;
}

export function homeDay(input: {
	now: Date;
	/** activeDays: the program days expected now */
	days: ActiveDay[];
	/** dueToday of those days */
	items: DueItem[];
	activeProgramId: string | null;
	/**
	 * The active program has days with a cadence, even waiting for their stage: its days without one are
	 * then extras (a short version, a hard day), never the rotation
	 */
	hasCadence?: boolean;
	sessions: HomeSession[];
	/** Its parts, those without a question left out or not */
	journal: JournalProgress[];
	/** The program waits for « Commencer »: nothing is expected, everything else can still be done */
	isNotStarted?: boolean;
}): HomeDay {
	const today = dayKeyOf(input.now);
	const doneSessions = input.sessions.filter(
		(session) =>
			session.is_done && dayKeyOf(new Date(session.date_session)) === today,
	);

	// activeDays keeps the days in their program's order: that order is the rotation's
	const free = input.days.filter(
		(day) => day.programId === input.activeProgramId && day.cadence === "free",
	);
	const nextId = nextProgramDay(
		free.map((day, position) => ({ id: day.id, position })),
		input.sessions,
	);
	const next = free.find((day) => day.id === nextId) ?? null;
	// A program that only has days in rotation expects its next one, once a day at most. Beside days
	// with a cadence, a day without one is only a possibility.
	const expectsNext =
		input.items.length === 0 &&
		!input.hasCadence &&
		!doneSessions.some((session) =>
			free.some((day) => day.id === session.program_day_id),
		);

	const expected: HomeTask[] = [];
	const others: HomeTask[] = [];
	for (const item of input.items) {
		const since =
			input.days.find((day) => day.id === item.dayId)?.activeSince ?? null;
		if (isExpectedToday(item, since, today)) {
			expected.push({ kind: "day", item });
		} else if (item.cadence === "per_week" && item.status !== "week_done") {
			others.push({ kind: "day", item });
		}
	}
	if (next) (expectsNext ? expected : others).push({ kind: "next", day: next });
	const parts = input.journal.filter((part) => part.total > 0);
	const openPart = (moment: JournalMoment) =>
		parts
			.filter((part) => part.moment === moment && !isJournalDone(part))
			.map((journal): HomeTask => ({ kind: "journal", journal }));
	// The morning's questions come before the first session, then only after what is due
	const isMorning = input.now.getHours() < MORNING_END_HOUR;
	if (isMorning) expected.unshift(...openPart("morning"));
	else expected.push(...openPart("morning"));
	expected.push(...openPart("day"), ...openPart("evening"));

	const open = openSession(input.sessions, today);
	const resume: HomeTask | null = open && {
		kind: "resume",
		sessionId: open.id,
		dayId: open.program_day_id,
		name: open.label ?? "Séance",
		startedAt: new Date(open.date_session).getTime(),
	};
	// The session under way is not offered a second time
	const isOther = (task: HomeTask) =>
		!open?.program_day_id || dayIdOf(task) !== open.program_day_id;

	const done: DoneItem[] = doneSessions
		.map((session): DoneItem & { at: number } => ({
			kind: "session",
			sessionId: session.id,
			name: session.label ?? "Séance",
			at: new Date(session.ended_at ?? session.date_session).getTime(),
		}))
		.sort((a, b) => a.at - b.at);
	for (const part of parts) {
		if (isJournalDone(part))
			done.push({ kind: "journal", moment: part.moment });
	}

	if (input.isNotStarted) {
		return {
			now: resume,
			later: [],
			others: [...expected, ...others].filter(isOther),
			done,
			isComplete: false,
		};
	}

	const left = expected.filter(isOther);
	const ready = left.find((task) => !isWaiting(task, input.now)) ?? null;
	// An undivided journal closes the day: it does not come first while a session waits for its hour
	const closesDay = ready?.kind === "journal" && ready.journal.moment === "day";
	const now =
		resume ??
		(closesDay && left.some((task) => isWaiting(task, input.now))
			? null
			: ready);
	return {
		now,
		later: left.filter((task) => task !== now),
		others: others.filter(isOther),
		done,
		isComplete: now === null && left.length === 0 && done.length > 0,
	};
}

/** What is left today and has to wait, when nothing can be done now; null otherwise */
export function nextAvailable(
	day: HomeDay,
): { kind: "session"; at: number } | { kind: "evening" } | null {
	if (day.now !== null) return null;
	const times = day.later.flatMap((task) =>
		task.kind === "day" && task.item.availableAt !== null
			? [task.item.availableAt]
			: [],
	);
	if (times.length > 0) return { kind: "session", at: Math.min(...times) };
	return day.later.some(
		(task) => task.kind === "journal" && task.journal.moment === "evening",
	)
		? { kind: "evening" }
		: null;
}

/** The columns of an indicator that say when it is asked (an Indicator fits) */
type AskedIndicator = {
	id: string;
	ask_on_session_day?: boolean;
	ask_after_program_day_id?: string | null;
	ask_if_indicator_id?: string | null;
};

/**
 * Which part of the journal each question belongs to. The questions about the day's sessions can only be
 * answered after them: they make the evening, the others the morning, and a question that depends on
 * another one goes with it. Without any question about the sessions, the journal is not divided.
 */
export function journalMomentOf(
	indicators: AskedIndicator[],
): (indicator: AskedIndicator) => JournalMoment {
	const byId = new Map(indicators.map((item) => [item.id, item]));
	const isEvening = (indicator: AskedIndicator): boolean => {
		// A chain of conditions never comes back on itself in the database; stay safe anyway
		const seen = new Set<string>();
		let current: AskedIndicator | undefined = indicator;
		while (current && !seen.has(current.id)) {
			if (current.ask_on_session_day || current.ask_after_program_day_id) {
				return true;
			}
			seen.add(current.id);
			current = current.ask_if_indicator_id
				? byId.get(current.ask_if_indicator_id)
				: undefined;
		}
		return false;
	};
	const isDivided = indicators.some(isEvening) && !indicators.every(isEvening);
	return (indicator) =>
		!isDivided ? "day" : isEvening(indicator) ? "evening" : "morning";
}

/** A day short enough for « Je n’ai que 3 minutes » */
export const SHORT_MINUTES = 3;

/**
 * The program days that fit in 3 minutes and can be done now: those without a cadence first (the short
 * versions the user wrote), then those of the day still to do. Nothing is shortened by the app.
 */
export function shortDays(input: {
	days: ActiveDay[];
	items: DueItem[];
	/** The program days done today */
	doneToday: Set<string>;
	minutesOf: (dayId: string) => number | null;
}): ActiveDay[] {
	const fits = input.days.filter((day) => {
		const minutes = input.minutesOf(day.id);
		return minutes !== null && minutes <= SHORT_MINUTES;
	});
	return [
		...fits.filter(
			(day) => day.cadence === "free" && !input.doneToday.has(day.id),
		),
		...fits.filter((day) =>
			input.items.some(
				(item) =>
					item.dayId === day.id &&
					item.status === "due" &&
					// Done today, a day expected a few times a week waits for another day
					(item.cadence === "per_day" || !input.doneToday.has(day.id)),
			),
		),
	];
}

/** How many full days without a trace before the app asks about them */
export const GAP_DAYS = 3;

export type TraceGap = {
	/** The last day with something noted (or the day before the start): names this gap */
	lastDay: DayKey;
	/** The days since, today left out */
	days: number;
};

/**
 * The days without any trace up to yesterday, from three on; null otherwise. Only for a user who has
 * something to do or note every day: three days between two sessions mean nothing on their own. No
 * trace is not a proof that nothing was done: the app asks, it does not conclude.
 */
export function traceGap(input: {
	today: DayKey;
	/** The days with a done session or a daily value */
	traceDays: DayKey[];
	/** The day the program started; null without a started program */
	startedOn: DayKey | null;
	expectsDaily: boolean;
}): TraceGap | null {
	if (!input.expectsDaily) return null;
	const known = input.traceDays.filter((day) => day <= input.today);
	if (input.startedOn !== null && input.startedOn <= input.today) {
		known.push(addDays(input.startedOn, -1));
	}
	const lastDay = known.sort().at(-1);
	if (lastDay === undefined) return null;
	const days = daysBetween(lastDay, input.today) - 1;
	return days >= GAP_DAYS ? { lastDay, days } : null;
}

// Where the user is -------------------------------------------------------------------------------

export type ProgramPosition = {
	/** "Phase 1 sur 4 · semaine 2" */
	title: string;
	/** The current stage's name, without the number the title already says; null when nothing is left */
	name: string | null;
	/** The stages in order, for the bar under the title */
	steps: ("past" | "current" | "upcoming")[];
};

/**
 * The program the screen speaks of: the main one (the first), started or not, so a parallel one under way
 * never hides that it is still waiting. Once it is finished, or while it has no stage to start with: the
 * first under way, else the first to start.
 */
export function shownPathway<
	T extends {
		pathway: { stages: unknown[] };
		overview: { state: Pick<PathwayState, "status"> };
	},
>(followed: T[]): T | null {
	const main = followed[0];
	if (!main) return null;
	const isUsable = (item: T) => item.pathway.stages.length > 0;
	if (isUsable(main) && main.overview.state.status !== "finished") return main;
	const first = (status: PathwayState["status"]) =>
		followed.find(
			(item) => isUsable(item) && item.overview.state.status === status,
		);
	return first("active") ?? first("not_started") ?? main;
}

/** "Phase 1 : reprise" next to "Phase 1 sur 4" says the number twice: "Reprise" */
export function stageShortName(name: string, number: number): string | null {
	const rest = name
		.trim()
		.replace(
			new RegExp(`^(phase|étape)\\s*${number}(?!\\d)\\s*[:.·–—-]*\\s*`, "i"),
			"",
		);
	return rest === "" ? null : rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** Where a started program is; null before its start */
export function programPosition(
	stages: Pick<Stage, "id" | "name" | "position">[],
	state: Pick<PathwayState, "status" | "stageId" | "stageName" | "daysInStage">,
): ProgramPosition | null {
	if (state.status === "not_started") return null;
	const sorted = [...stages].sort((a, b) => a.position - b.position);
	if (state.status === "finished") {
		return {
			title: "Programme terminé",
			name: null,
			steps: sorted.map(() => "past"),
		};
	}
	const index = sorted.findIndex((stage) => stage.id === state.stageId);
	const week =
		state.daysInStage === null ? null : Math.ceil(state.daysInStage / 7);
	const weekText = week === null ? "" : ` · semaine ${week}`;
	// The current stage was deleted: only its name is known
	if (index < 0) {
		return {
			title: `${state.stageName ?? "Étape supprimée"}${weekText}`,
			name: null,
			steps: [],
		};
	}
	const word = stageWord(sorted);
	return {
		title: `${word.charAt(0).toUpperCase()}${word.slice(1)} ${index + 1} sur ${sorted.length}${weekText}`,
		name: stageShortName(sorted[index].name, index + 1),
		steps: sorted.map((_, i) =>
			i < index ? "past" : i === index ? "current" : "upcoming",
		),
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

const withHardSpaces = (text: string) =>
	text.replace(/(\d) h/g, "$1\u00a0h").replace(/h (\d)/g, "h\u00a0$1");

/** "à 16 h 30", "demain à 9 h", the hour kept on one line: "8 h 30" never breaks */
export const availableText = (at: number, now: Date) =>
	withHardSpaces(availabilityText(at, now));

/** "2e sur 3 aujourd’hui", "1re sur 2 cette semaine"; null for a day done once a day */
export function occurrenceText(item: DueItem): string | null {
	const isDaily = item.cadence === "per_day";
	const total = isDaily ? item.count : (item.targetWeek ?? item.count);
	const number = (isDaily ? item.doneToday : item.doneWeek) + 1;
	if (isDaily && total === 1) return null;
	const rank = number === 1 ? "1re" : `${number}e`;
	return `${rank} sur ${total} ${isDaily ? "aujourd’hui" : "cette semaine"}`;
}

/** The journal in words: "16 questions", "3 questions restantes" once some are answered */
export function journalText(
	journal: Pick<JournalProgress, "filled" | "total">,
): string {
	const left = Math.max(0, journal.total - journal.filled);
	const questions = `${left} question${left > 1 ? "s" : ""}`;
	return journal.filled === 0
		? questions
		: `${questions} restante${left > 1 ? "s" : ""}`;
}

/** The names two tasks share: those rows also say their program */
export function sharedNames(day: HomeDay): Set<string> {
	const names = [day.now, ...day.later, ...day.others].flatMap((task) =>
		task?.kind === "day"
			? [task.item.name]
			: task?.kind === "next"
				? [task.day.name]
				: [],
	);
	return new Set(names.filter((name, index) => names.indexOf(name) !== index));
}

/**
 * The current stage in one line: "Jour 2 sur environ 21 · 1 condition sur 3 remplie". The indicative
 * length only when the stage has one, the conditions only when it has some.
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
		const s = evaluation.met > 1 ? "s" : "";
		parts.push(
			`${evaluation.met} condition${s} sur ${evaluation.total} remplie${s}`,
		);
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
