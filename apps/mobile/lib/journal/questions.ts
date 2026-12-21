// The journal asked one question at a time: which indicators a day asks, in which order, and which
// one comes next. Pure, unit-tested with `npm test`.
import {
	activeIndicators,
	askedIndicators,
	groupIndicators,
	inWindow,
	type AskContext,
	type Indicator,
} from "./indicators.ts";
import { periodicStates, type PeriodicState } from "./periodic.ts";
import { entryDateFor, indexEntries, type Entry } from "./values.ts";

export type JournalSection = "day" | "week" | "checks";

export type JournalDay<T extends Indicator> = {
	/** What the day asks, every day's indicators only: the day is over once they are answered */
	day: T[];
	/** Noted once for the week of the day */
	week: T[];
	/** The checks open that day: never expected */
	checks: T[];
	/** Every check inside its period, open or not */
	periodic: { indicator: T; state: PeriodicState }[];
};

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
	return {
		day: asked.filter((indicator) => indicator.cadence === "daily"),
		week: asked.filter((indicator) => indicator.cadence === "weekly"),
		checks: periodic
			.filter((item) => item.state.open)
			.map((item) => item.indicator),
		periodic,
	};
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
