// Local reminders, planned day by day (ADR-0005). A local notification is scheduled in advance and
// cannot check anything when it fires, so the app plans the coming days from what it knows now and
// plans them again whenever that changes: a session done, a journal value, a stage, a cadence, a
// setting, or the app coming back. A day with nothing due, or with everything done, gets no reminder.
// Pure, unit-tested with `npm test`: the device's time zone is only read through `Date`.
import {
	addDays,
	dateOfDayKey,
	dayKeyOf,
	daysBetween,
	mondayOf,
} from "../journal/dates.ts";
import {
	askedIndicators,
	routineIndicators,
	type Indicator,
} from "../journal/indicators.ts";
import { journalProgress, type Entry } from "../journal/values.ts";
import { dueToday, type DueItem } from "../pathway/cadence.ts";
import type { ActiveDay, DayKey, SessionFact } from "../pathway/model.ts";

export type ReminderTime = { hour: number; minute: number };

/** What the user chose on this device; both reminders are off until turned on */
export type ReminderSettings = {
	sessions: ReminderTime & { enabled: boolean };
	journal: ReminderTime & { enabled: boolean };
};

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
	sessions: { enabled: false, hour: 9, minute: 0 },
	journal: { enabled: false, hour: 20, minute: 30 },
};

/** The settings in one line, for the row that opens them: « Séances à 09:00 · journal à 20:30 » */
export function remindersText(settings: ReminderSettings): string {
	const on = [
		settings.sessions.enabled && `séances à ${timeText(settings.sessions)}`,
		settings.journal.enabled && `journal à ${timeText(settings.journal)}`,
	].filter((text) => text !== false);
	if (on.length === 0) return "Aucun";
	const text = on.join(" · ");
	return text[0].toLocaleUpperCase("fr") + text.slice(1);
}

/** Days planned ahead: without opening the app for a week, the reminders stop on their own */
export const PLANNED_DAYS = 7;
/** iOS keeps 64 pending local notifications per app: stay well under, the rest timer needs one */
export const MAX_PLANNED = 40;
/** A day that becomes available after its delay moves that day's reminder, but not past this hour */
export const LATEST_HOUR = 22;
/** Every reminder id starts with it, so they are cancelled without touching the rest timer */
export const REMINDER_ID_PREFIX = "reminder:";

export type ReminderKind = "sessions" | "journal";

export type PlannedReminder = {
	/** "reminder:sessions:2026-12-07": one per kind and day */
	id: string;
	kind: ReminderKind;
	day: DayKey;
	/** When it fires, in ms */
	at: number;
	title: string;
	body: string;
	/** The screen a tap opens */
	url: "/" | "/journal";
};

/** What the plan reads: the program days expected now, the sessions, and the journal */
export type ReminderState = {
	days: ActiveDay[];
	sessions: SessionFact[];
	/** The indicators still entered (weekly ones count on their week's Monday), with their condition */
	indicators: (Pick<Indicator, "id" | "cadence"> &
		Pick<
			Partial<Indicator>,
			"ask_after_program_day_id" | "ask_if_indicator_id"
		>)[];
	entries: Entry[];
};

const MINUTE_MS = 60 * 1000;
/** A reminder closer than this to now is not scheduled: iOS rejects a date already past */
const MARGIN_MS = MINUTE_MS;

/** The moment of a local time on a day, in the device's time zone (a time skipped by a change of
 * hour moves forward, as the clock does) */
export function momentOf(day: DayKey, time: ReminderTime): number {
	const date = dateOfDayKey(day);
	date.setHours(time.hour, time.minute, 0, 0);
	return date.getTime();
}

/** "09:00" */
export function timeText(time: ReminderTime): string {
	return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
}

function quoted(name: string) {
	return `« ${name} »`;
}

function progressText(item: DueItem): string {
	if (item.cadence === "per_week") {
		return `${quoted(item.name)} : ${item.doneWeek} sur ${item.targetWeek} cette semaine.`;
	}
	if (item.targetToday === 1)
		return `${quoted(item.name)} est prévu aujourd'hui.`;
	return `${quoted(item.name)} : ${item.doneToday} sur ${item.targetToday} aujourd'hui.`;
}

/** "« A », « B » et « C »"; beyond three, "« A », « B » et 2 autres" */
function namesText(names: string[]): string {
	const shown = names.length > 3 ? names.slice(0, 2) : names;
	const rest = names.length - shown.length;
	const parts = shown.map(quoted);
	if (rest > 0) return `${parts.join(", ")} et ${rest} autres`;
	if (parts.length === 1) return parts[0];
	return `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`;
}

/** The words of a sessions reminder: the program days the user named, nothing else */
export function sessionsMessage(items: DueItem[]): {
	title: string;
	body: string;
} {
	if (items.length === 1) {
		return { title: "Séance du jour", body: progressText(items[0]) };
	}
	return {
		title: "Séances du jour",
		body: `Prévu aujourd'hui : ${namesText(items.map((item) => item.name))}.`,
	};
}

/** The words of a journal reminder */
export function journalMessage(progress: { filled: number; total: number }): {
	title: string;
	body: string;
} {
	const left = progress.total - progress.filled;
	if (progress.filled === 0) {
		return {
			title: "Journal du jour",
			body: "Quelques instants pour noter ta journée.",
		};
	}
	return {
		title: "Journal du jour",
		body:
			left === 1
				? "Il reste un indicateur à noter aujourd'hui."
				: `Il reste ${left} indicateurs à noter aujourd'hui.`,
	};
}

/**
 * Whether a day done n times a week deserves a reminder on `day`: its sessions are spread evenly
 * over the week (2 a week: Monday and Thursday; 3: Monday, Wednesday, Friday), and a reminder comes
 * from a session's turn until it is done. A week already on pace stays silent.
 */
export function weeklyReminderDue(item: DueItem, day: DayKey): boolean {
	if (item.cadence !== "per_week" || item.targetWeek === null) return true;
	const weekday = daysBetween(mondayOf(day), day);
	let expected = 0;
	for (let turn = 0; turn < item.targetWeek; turn++) {
		if (Math.floor((turn * 7) / item.targetWeek) <= weekday) expected++;
	}
	return item.doneWeek < expected;
}

/**
 * The program days still due on `day` at a moment of that day, as far as is known now. A day waiting
 * for its minimum delay at the chosen time moves the reminder to when it is available again, the
 * same day and before LATEST_HOUR; otherwise that day has no sessions reminder.
 */
function sessionsReminder(
	day: DayKey,
	time: ReminderTime,
	state: ReminderState,
): { at: number; items: DueItem[] } | null {
	const at = momentOf(day, time);
	const items = dueToday(state.days, state.sessions, new Date(at));
	const reminded = (item: DueItem) =>
		item.status === "due" && weeklyReminderDue(item, day);
	const due = items.filter(reminded);
	if (due.length > 0) return { at, items: due };

	const latest = momentOf(day, { hour: LATEST_HOUR, minute: 0 });
	const next = items
		.flatMap((item) =>
			item.status === "waiting" &&
			item.availableAt !== null &&
			weeklyReminderDue(item, day)
				? [item.availableAt]
				: [],
		)
		// Rounded up to the minute, so the day is available when the reminder fires
		.map((moment) => Math.ceil(moment / MINUTE_MS) * MINUTE_MS)
		.filter((moment) => moment <= latest && dayKeyOf(new Date(moment)) === day)
		.sort((a, b) => a - b)[0];
	if (next === undefined) return null;
	const later = dueToday(state.days, state.sessions, new Date(next)).filter(
		reminded,
	);
	return later.length > 0 ? { at: next, items: later } : null;
}

/**
 * The reminders to schedule for the next `days` days, today included, in time order and at most
 * `max`. A reminder whose time has passed is left out; today's reminders follow what is already done,
 * the next days' expect everything (only the week's done sessions and the last session's delay carry
 * over). Calling it again after any change gives the new plan.
 */
export function planReminders(
	settings: ReminderSettings,
	state: ReminderState,
	now: Date,
	options: { days?: number; max?: number } = {},
): PlannedReminder[] {
	const count = options.days ?? PLANNED_DAYS;
	const max = options.max ?? MAX_PLANNED;
	const today = dayKeyOf(now);
	const earliest = now.getTime() + MARGIN_MS;
	const planned: PlannedReminder[] = [];

	for (let offset = 0; offset < count; offset++) {
		const day = addDays(today, offset);

		if (settings.sessions.enabled) {
			const reminder = sessionsReminder(day, settings.sessions, state);
			if (reminder && reminder.at >= earliest) {
				planned.push({
					id: `${REMINDER_ID_PREFIX}sessions:${day}`,
					kind: "sessions",
					day,
					at: reminder.at,
					...sessionsMessage(reminder.items),
					url: "/",
				});
			}
		}

		// A periodic indicator never makes the journal incomplete
		const routine = routineIndicators(state.indicators);
		if (settings.journal.enabled && routine.length > 0) {
			const at = momentOf(day, settings.journal);
			// An indicator with a condition is expected only once it is asked that day
			const progress = journalProgress(
				askedIndicators(routine, day, state),
				state.entries,
				day,
			);
			if (at >= earliest && progress.filled < progress.total) {
				planned.push({
					id: `${REMINDER_ID_PREFIX}journal:${day}`,
					kind: "journal",
					day,
					at,
					...journalMessage(progress),
					url: "/journal",
				});
			}
		}
	}

	return planned.sort((a, b) => a.at - b.at).slice(0, max);
}

/** The settings read back from the device, every field checked: anything odd falls back to the default */
export function parseReminderSettings(raw: unknown): ReminderSettings {
	const object =
		raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
	const read = (key: ReminderKind) => {
		const fallback = DEFAULT_REMINDER_SETTINGS[key];
		const value = object[key];
		if (!value || typeof value !== "object") return fallback;
		const entry = value as Record<string, unknown>;
		const hour = entry.hour;
		const minute = entry.minute;
		const validHour =
			typeof hour === "number" &&
			Number.isInteger(hour) &&
			hour >= 0 &&
			hour <= 23;
		const validMinute =
			typeof minute === "number" &&
			Number.isInteger(minute) &&
			minute >= 0 &&
			minute <= 59;
		return {
			enabled: entry.enabled === true,
			hour: validHour ? hour : fallback.hour,
			minute: validMinute ? minute : fallback.minute,
		};
	};
	return { sessions: read("sessions"), journal: read("journal") };
}

/** A plan as a string, to schedule again only when something changed */
export function planSignature(plan: PlannedReminder[]): string {
	return plan
		.map((reminder) => `${reminder.id}@${reminder.at}|${reminder.body}`)
		.join("\n");
}
