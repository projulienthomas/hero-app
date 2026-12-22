// The journal asked one question at a time: which indicators a day asks, in which order, and which
// one comes next. Pure, unit-tested with `npm test`.
import { EVENING_START_HOUR } from "../pathway/home.ts";
import { addDays } from "./dates.ts";
import {
	activeIndicators,
	askedIndicators,
	groupIndicators,
	inWindow,
	isEvening,
	isOptional,
	routineIndicators,
	type AskContext,
	type Indicator,
} from "./indicators.ts";
import { periodicStates, type PeriodicState } from "./periodic.ts";
import { entryDateFor, indexEntries, type Entry } from "./values.ts";

/** What a day opens on. "day" is the whole day, morning then evening: a past day, or no evening at all */
export type JournalMoment = "day" | "morning" | "evening";

/** A run of questions */
export type JournalSection = JournalMoment | "checks";

export type JournalDay<T extends Indicator> = {
	/**
	 * What the day asks, morning then evening: the day is over once they are answered. Each moment ends
	 * with its weekly questions, noted once for the week: already answered, they are passed over.
	 */
	day: T[];
	morning: T[];
	evening: T[];
	/** The journal asks something in the morning and in the evening: the day has two moments */
	isDivided: boolean;
	/** The details the user may add (`isOptional`), daily or weekly: never expected */
	details: T[];
	/** The checks open that day: never expected */
	checks: T[];
	/** Every check inside its period, open or not */
	periodic: { indicator: T; state: PeriodicState }[];
};

/** The evening's questions come first from this hour on, as on the home screen */
export const EVENING_FROM = EVENING_START_HOUR;

/** The indicators in the order they are asked: by group, as the full list shows them */
function inOrder<T extends Indicator>(indicators: T[]): T[] {
	return groupIndicators(indicators).flatMap((group) => group.indicators);
}

/**
 * What a day of the journal asks. `periodicDays` is null until the history of the checks is read: none
 * is offered then, so none looks open by mistake.
 */
export function journalDay<T extends Indicator>(
	indicators: T[],
	day: string,
	ctx: AskContext,
	periodicDays: { indicator_id: string; entry_date: string }[] | null,
): JournalDay<T> {
	const active = activeIndicators(indicators);
	const asked = inOrder(askedIndicators(active, day, ctx));
	const periodic = periodicDays
		? periodicStates(
				inOrder(active.filter((indicator) => inWindow(indicator, day))),
				periodicDays,
				day,
			)
		: [];
	const expected = asked.filter((indicator) => !isOptional(indicator));
	const run = (["daily", "weekly"] as const).flatMap((cadence) =>
		expected.filter((indicator) => indicator.cadence === cadence),
	);
	const isOfEvening = (indicator: T) => isEvening(indicator, active);
	const morning = run.filter((indicator) => !isOfEvening(indicator));
	const evening = run.filter(isOfEvening);
	// Read from all the journal asks in this period, so a day without a session keeps its two moments
	const routine = routineIndicators(active).filter((indicator) =>
		inWindow(indicator, day),
	);
	return {
		day: [...morning, ...evening],
		morning,
		evening,
		isDivided: routine.some(isOfEvening) && !routine.every(isOfEvening),
		details: asked.filter(isOptional),
		checks: periodic
			.filter((item) => item.state.open)
			.map((item) => item.indicator),
		periodic,
	};
}

/**
 * The questions a day opens on: today those of the moment, in the evening the morning's when nothing is
 * left to answer that evening; the whole day otherwise. `open` counts the questions left.
 */
export function openingSection(
	isDivided: boolean,
	open: { morning: number; evening: number },
	isToday: boolean,
	hour: number,
): JournalMoment {
	if (!isToday || !isDivided) return "day";
	if (hour < EVENING_FROM) return "morning";
	return open.evening === 0 && open.morning > 0 ? "morning" : "evening";
}

/** The indicators of a list without a value on the day shown */
export function unanswered<T extends Pick<Indicator, "id" | "cadence">>(
	indicators: T[],
	entries: Entry[],
	day: string,
): T[] {
	const index = indexEntries(entries);
	return indicators.filter(
		(indicator) =>
			index.get(indicator.id, entryDateFor(indicator, day)) === null,
	);
}

/**
 * The next question to answer after one (null: from the start), among the open ones. Past the end it
 * comes back to the first left open before, such as an answer that could not be saved; null: over.
 */
export function nextQuestion<T extends Pick<Indicator, "id">>(
	questions: T[],
	open: Pick<Indicator, "id">[],
	after: string | null,
): T | null {
	const isOpen = (question: T) => open.some((item) => item.id === question.id);
	const start = questions.findIndex((question) => question.id === after) + 1;
	return (
		questions.slice(start).find(isOpen) ??
		questions.slice(0, start).find(isOpen) ??
		null
	);
}

/** How many cases of a scale fit a row of large targets: two even rows for 0 to 10 */
export function scaleColumns(steps: number, largeText: boolean): number {
	const most = largeText ? 4 : 6;
	if (steps <= most) return steps;
	return Math.min(most, Math.ceil(steps / 2));
}

/** How long a skipped question is remembered: older days are rarely opened again */
const SKIP_DAYS = 14;

/** The skips (`id|day`) still worth keeping, from what the device had stored */
export function keptSkips(stored: unknown, today: string): string[] {
	if (!Array.isArray(stored)) return [];
	const from = addDays(today, -SKIP_DAYS);
	const kept = stored.filter(
		(key): key is string =>
			typeof key === "string" && (key.split("|")[1] ?? "") >= from,
	);
	return [...new Set(kept)];
}
