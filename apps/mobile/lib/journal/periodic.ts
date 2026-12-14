// Periodic indicators (ADR-0003): an indicator noted every n days, such as a monthly check, on the day
// it is noted. The journal opens it once its day has come and says when the next one comes otherwise;
// it is never presented as late, and the reminders leave it out. Pure, unit-tested with `npm test`.
import { addDays } from "./dates.ts";
import type { Indicator } from "./indicators.ts";

export type PeriodicState = {
	/** The newest day noted before the day shown; null: never */
	last: string | null;
	/** The day the next one comes, n days after the last; null: never noted yet */
	next: string | null;
	/** Noted on the day shown */
	noted: boolean;
	/** Offered on the day shown: noted that day, never noted, or its day has come */
	open: boolean;
};

/**
 * Where a periodic indicator stands on a day shown, from the days it was noted (in any order). A value
 * noted later than that day does not count: going back in the journal shows the day as it was.
 */
export function periodicState(
	intervalDays: number,
	notedDays: string[],
	day: string,
): PeriodicState {
	const noted = notedDays.includes(day);
	const before = notedDays.filter((noted) => noted < day).sort();
	const last = before.at(-1) ?? null;
	const next = last === null ? null : addDays(last, intervalDays);
	return { last, next, noted, open: noted || next === null || day >= next };
}

/** The periodic indicators of a list and their state on a day, from the entries of their history */
export function periodicStates<T extends Pick<Indicator, "id" | "cadence" | "interval_days">>(
	indicators: T[],
	entries: { indicator_id: string; entry_date: string }[],
	day: string,
): { indicator: T; state: PeriodicState }[] {
	return indicators
		.filter((indicator) => indicator.cadence === "periodic")
		.map((indicator) => ({
			indicator,
			state: periodicState(
				indicator.interval_days ?? 1,
				entries
					.filter((entry) => entry.indicator_id === indicator.id)
					.map((entry) => entry.entry_date),
				day,
			),
		}));
}
