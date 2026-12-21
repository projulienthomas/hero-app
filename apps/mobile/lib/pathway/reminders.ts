// A pathway's reminders (ADR-0004): checkpoints the user writes, due `after_days` days after the
// pathway's start (its first transition), shown from that day on until the user marks them done. They
// are never read to decide anything. Also their form's checks, their export and how an import adds
// them. Pure, unit-tested with `npm test`.
import { addDays, daysBetween } from "../journal/dates.ts";
import type { DayKey } from "./model.ts";

export const REMINDER_LABEL_MAX = 80;
export const REMINDER_NOTE_MAX = 1000;
/** About ten years: a pathway is followed over weeks or months */
export const REMINDER_MAX_DAYS = 3650;

/** A reminder as saved (a pathway_reminders row fits) */
export type PathwayReminder = {
	id: string;
	pathway_id: string;
	/** Days after the start: 0 is the start day */
	after_days: number;
	label: string;
	note: string | null;
	/** The user's local day they marked it done; null while it is not */
	done_on: string | null;
};

export type ReminderState<T extends PathwayReminder = PathwayReminder> = {
	reminder: T;
	/** The day it is due; null while the pathway has not started */
	day: DayKey | null;
	status: "due" | "upcoming" | "done";
};

const byDays = (a: PathwayReminder, b: PathwayReminder) =>
	a.after_days - b.after_days || a.label.localeCompare(b.label);

/**
 * Each reminder with its day and status, by day. Done once marked; due from its day on while the
 * pathway has started; upcoming otherwise (a pathway not started has no day yet).
 */
export function reminderStates<T extends PathwayReminder>(
	reminders: T[],
	startedOn: DayKey | null,
	today: DayKey,
): ReminderState<T>[] {
	return [...reminders].sort(byDays).map((reminder) => {
		const day = startedOn ? addDays(startedOn, reminder.after_days) : null;
		const status =
			reminder.done_on !== null
				? "done"
				: day !== null && day <= today
					? "due"
					: "upcoming";
		return { reminder, day, status };
	});
}

/** The reminders due now, the oldest first */
export function dueReminders<T extends PathwayReminder>(
	reminders: T[],
	startedOn: DayKey | null,
	today: DayKey,
): ReminderState<T>[] {
	return reminderStates(reminders, startedOn, today).filter(
		(state) => state.status === "due",
	);
}

/** "Jour 1" is the start day, as the pathway screen counts */
export const reminderDayText = (afterDays: number) => `Jour ${afterDays + 1}`;

/**
 * When a reminder stands, in words: "Aujourd’hui", "Depuis le 3 déc.", "Le 10 déc. · dans 5 jours",
 * "Fait le 3 déc.", "Jour 43 du programme" before the start. `format` writes a day (shortDay on screen).
 */
export function reminderWhenText(
	state: ReminderState,
	today: DayKey,
	format: (day: DayKey) => string,
): string {
	if (state.status === "done" && state.reminder.done_on) {
		return `Fait le ${format(state.reminder.done_on)}`;
	}
	if (state.day === null) {
		return `${reminderDayText(state.reminder.after_days)} du programme`;
	}
	const gap = daysBetween(today, state.day);
	if (gap === 0) return "Aujourd’hui";
	if (gap < 0) {
		return `Depuis le ${format(state.day)}`;
	}
	return `Le ${format(state.day)} · dans ${gap} jour${gap > 1 ? "s" : ""}`;
}

// The form ---------------------------------------------------------------------------------------

/** The form of a reminder, every field as typed */
export type ReminderDraft = {
	/** "Jour n" of the pathway, as typed: 1 is the start day */
	day: string;
	label: string;
	note: string;
};

export type ReminderField = "day" | "label" | "note";

export type ReminderValues = Pick<
	PathwayReminder,
	"after_days" | "label" | "note"
>;

export function emptyReminderDraft(): ReminderDraft {
	return { day: "", label: "", note: "" };
}

export function draftFromReminder(
	reminder: Pick<PathwayReminder, "after_days" | "label" | "note">,
): ReminderDraft {
	return {
		day: String(reminder.after_days + 1),
		label: reminder.label,
		note: reminder.note ?? "",
	};
}

/** Checks the form and returns the columns to write, or the sentence to show */
export function validateReminderDraft(
	draft: ReminderDraft,
):
	| { ok: true; values: ReminderValues }
	| { ok: false; message: string; field: ReminderField } {
	const day = Number(draft.day.trim());
	if (
		draft.day.trim() === "" ||
		!Number.isInteger(day) ||
		day < 1 ||
		day > REMINDER_MAX_DAYS + 1
	) {
		return {
			ok: false,
			message: `Indique le jour du programme, de 1 à ${REMINDER_MAX_DAYS + 1}.`,
			field: "day",
		};
	}
	const label = draft.label.trim();
	if (label === "") {
		return { ok: false, message: "Donne un titre au rappel.", field: "label" };
	}
	if (label.length > REMINDER_LABEL_MAX) {
		return {
			ok: false,
			message: `Le titre fait au plus ${REMINDER_LABEL_MAX} caractères.`,
			field: "label",
		};
	}
	const note = draft.note.trim();
	if (note.length > REMINDER_NOTE_MAX) {
		return {
			ok: false,
			message: `La note fait au plus ${REMINDER_NOTE_MAX} caractères.`,
			field: "note",
		};
	}
	return {
		ok: true,
		values: { after_days: day - 1, label, note: note === "" ? null : note },
	};
}

// Export and import ------------------------------------------------------------------------------

// Drops the keys that hold nothing, as the rest of the export
const compact = <T extends Record<string, unknown>>(row: T): Partial<T> =>
	Object.fromEntries(
		Object.entries(row).filter(
			([, value]) => value !== null && value !== undefined && value !== "",
		),
	) as Partial<T>;

/** A pathway's reminders as the export writes them, with the import's keys */
export function exportReminders(reminders: PathwayReminder[]) {
	return [...reminders].sort(byDays).map((reminder) =>
		compact({
			after_days: reminder.after_days,
			label: reminder.label,
			note: reminder.note,
			done_on: reminder.done_on,
		}),
	);
}

/** A reminder of the import file */
export type ImportReminder = {
	after_days: number;
	label: string;
	note?: string | null;
	done_on?: string | null;
};

export type ReminderInsert = {
	id: string;
	pathway_id: string;
	after_days: number;
	label: string;
	note: string | null;
	done_on: string | null;
};

// A reminder is the same as another on the same day with the same title (case and spaces ignored)
const reminderKey = (reminder: { after_days: number; label: string }) =>
	`${reminder.after_days}|${reminder.label.trim().toLowerCase()}`;

/**
 * The reminders of the file a pathway does not have yet, as rows to insert. One already there (same
 * day, same title) is left as it is: its note and whether it is done are the account's.
 */
export function planReminders(
	file: ImportReminder[] | null | undefined,
	saved: { after_days: number; label: string }[],
	pathwayId: string,
	newId: () => string,
): ReminderInsert[] {
	const seen = new Set(saved.map(reminderKey));
	const rows: ReminderInsert[] = [];
	for (const reminder of file ?? []) {
		const key = reminderKey(reminder);
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({
			id: newId(),
			pathway_id: pathwayId,
			after_days: reminder.after_days,
			label: reminder.label.trim(),
			note: reminder.note?.trim() || null,
			done_on: reminder.done_on ?? null,
		});
	}
	return rows;
}
