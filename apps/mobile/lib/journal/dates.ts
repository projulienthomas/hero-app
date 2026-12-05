// Calendar days of the journal. A day is the user's local calendar day, carried as a 'yyyy-MM-dd'
// string (a "day key") from the screen to the database: it is never derived from a UTC timestamp, so
// an entry noted at 23:30 in Auckland stays on that day. Only `dayKeyOf` reads the device's time
// zone; everything else is arithmetic on the key. Pure, unit-tested with `npm test`.

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(value: number, length: number) {
	return String(value).padStart(length, "0");
}

// A day key as a UTC timestamp at midnight: arithmetic on it never meets a daylight saving change
function toUtc(key: string): number {
	const [year, month, day] = key.split("-").map(Number);
	return Date.UTC(year, month - 1, day);
}

function fromUtc(time: number): string {
	const date = new Date(time);
	return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
}

/** The local calendar day of a moment, as the device sees it */
export function dayKeyOf(date: Date): string {
	return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/** True for a real calendar day written 'yyyy-MM-dd' */
export function isDayKey(value: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(value) && fromUtc(toUtc(value)) === value;
}

/** Local midnight of a day key, for formatting and for a chart's time axis */
export function dateOfDayKey(key: string): Date {
	const [year, month, day] = key.split("-").map(Number);
	return new Date(year, month - 1, day);
}

export function addDays(key: string, count: number): string {
	return fromUtc(toUtc(key) + count * DAY_MS);
}

/** Days from `from` to `to`: positive when `to` is later */
export function daysBetween(from: string, to: string): number {
	return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/** The Monday of the week of a day (weeks run Monday to Sunday) */
export function mondayOf(key: string): string {
	// getUTCDay: 0 is Sunday
	const weekday = new Date(toUtc(key)).getUTCDay();
	return addDays(key, -((weekday + 6) % 7));
}

/** Every day from `from` to `to`, both included; empty when `to` is before `from` */
export function dayRange(from: string, to: string): string[] {
	const days: string[] = [];
	for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
	return days;
}

/** The seven days of the week of a day, Monday first */
export function weekOf(key: string): { from: string; to: string } {
	const monday = mondayOf(key);
	return { from: monday, to: addDays(monday, 6) };
}

/** The first and last day of the month of a day */
export function monthOf(key: string): { from: string; to: string } {
	const [year, month] = key.split("-").map(Number);
	const from = `${pad(year, 4)}-${pad(month, 2)}-01`;
	// Day 0 of the next month is the last day of this one
	const to = fromUtc(Date.UTC(year, month, 0));
	return { from, to };
}

/** The first day of the month `count` months after the month of a day (before when negative) */
export function addMonths(key: string, count: number): string {
	const [year, month] = key.split("-").map(Number);
	return fromUtc(Date.UTC(year, month - 1 + count, 1));
}

export const PERIODS = ["6w", "3m", "all"] as const;
export type Period = (typeof PERIODS)[number];

/** First day of a period ending today; null for the whole history */
export function periodStart(period: Period, today: string): string | null {
	if (period === "all") return null;
	// Whole weeks back, so the weekly counts of the first week are complete
	return period === "6w"
		? addDays(mondayOf(today), -5 * 7)
		: addDays(mondayOf(today), -12 * 7);
}
