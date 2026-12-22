// « Fait comme prévu »: a routine the user already knows, noted after the fact in one tap. What it writes
// is a finished session without exercises, sets nor duration: the user said it was done, not how many
// reps, so nothing downstream (records, targets, performance criteria) can read more into it. Its id is
// the day's with the date and the occurrence in it: tried again, or tapped on two phones, it stays one
// session. Pure, unit-tested with `npm test`.
import { dayKeyOf, daysBetween } from "../journal/dates.ts";
import { dueToday } from "../pathway/cadence.ts";
import type { ActiveDay, DayKey } from "../pathway/model.ts";
import {
	createLocalDraft,
	type LocalSession,
	type SessionDraft,
} from "./draft.ts";

/** What the session says of itself, shown and editable as any session's note */
export const AS_PLANNED_NOTE = "Fait comme prévu";

/** The same routine is not offered again right after it was noted: a second tap is a slip */
export const REPEAT_AFTER_MS = 10 * 60 * 1000;

const PREFIX_LENGTH = 24;

/** The id of a day's nth routine noted on a date: the day's own id, its last digits replaced */
export function routineSessionId(
	dayId: string,
	date: DayKey,
	occurrence: number,
): string {
	const number = daysBetween("1970-01-01", date) * 1000 + occurrence;
	return dayId.slice(0, PREFIX_LENGTH) + number.toString(16).padStart(12, "0");
}

/** Whether a session was noted by « Fait comme prévu » rather than run */
export const isRoutineSession = (sessionId: string, dayId: string) =>
	sessionId !== dayId &&
	sessionId.slice(0, PREFIX_LENGTH) === dayId.slice(0, PREFIX_LENGTH);

/** The first id free today: one noted then cancelled does not take the place of another */
export function nextRoutineId(
	dayId: string,
	date: DayKey,
	used: ReadonlySet<string>,
): string {
	let occurrence = 0;
	while (used.has(routineSessionId(dayId, date, occurrence))) occurrence += 1;
	return routineSessionId(dayId, date, occurrence);
}

/** The finished session « Fait comme prévu » notes, to send as soon as the server answers */
export function asPlannedDraft(
	sessionId: string,
	session: Omit<LocalSession, "dateSession">,
	now: Date,
): SessionDraft {
	return {
		...createLocalDraft(sessionId, session, now),
		asPlanned: true,
		begun: true,
		stepKey: null,
		finishedAt: now.toISOString(),
	};
}

export type RoutineRow = {
	id: string;
	program_day_id: string | null;
	date_session: string;
	ended_at: string | null;
	is_done: boolean;
	/** Exercises logged in it (absent when nothing was read of them) */
	exercise_count?: number;
};

/** Why the routine is to be opened rather than noted at once */
export type LookReason =
	/** Not a routine: its sets are to be recorded one by one */
	| "guided"
	/** Its stage has not started, or is over */
	| "inactive"
	/** A watch rule of the user holds: its text comes first */
	| "watch"
	/** Never finished yet */
	| "first"
	/** Its exercises or its dose changed since it was last done */
	| "changed"
	/** The usual place asks for another movement */
	| "variant";

export type RoutineState = {
	/** Last time today; `canUndo`: noted in one tap, and nothing was added to it since */
	last: { sessionId: string; at: number; canUndo: boolean } | null;
	action:
		| { kind: "confirm" }
		| { kind: "look"; reason: LookReason }
		| { kind: "resume"; sessionId: string }
		/** Its minimum delay is running */
		| { kind: "wait"; until: number }
		/** Noted a moment ago, or as often as planned */
		| { kind: "done" };
	/** When this may change on its own, in ms */
	changesAt: number | null;
};

export function routineState(input: {
	day: {
		id: string;
		isQuick: boolean;
		/** Last change of the day or of one of its exercises */
		changedAt: string;
	};
	/** The day as expected now (activeDays); null when it is not */
	active: ActiveDay | null;
	/** The sessions read, those of the phone included (useSessionsRange) */
	sessions: RoutineRow[];
	watchHolds: boolean;
	needsVariant: boolean;
	now: Date;
}): RoutineState {
	const { day, active, now } = input;
	const today = dayKeyOf(now);
	const own = input.sessions
		.filter((row) => row.program_day_id === day.id)
		.map((row) => ({
			...row,
			day: dayKeyOf(new Date(row.date_session)),
			at: new Date(row.ended_at ?? row.date_session).getTime(),
		}))
		.sort((a, b) => b.at - a.at);
	const done = own.filter((row) => row.is_done);
	const latest = done.find((row) => row.day === today) ?? null;
	const last = latest && {
		sessionId: latest.id,
		at: latest.at,
		canUndo:
			isRoutineSession(latest.id, day.id) && (latest.exercise_count ?? 0) === 0,
	};
	const state = (
		action: RoutineState["action"],
		changesAt: number | null = null,
	): RoutineState => ({ last, action, changesAt });

	const open = own.find((row) => !row.is_done && row.day === today);
	if (open) return state({ kind: "resume", sessionId: open.id });

	const due = active
		? dueToday(
				[active],
				own.map((row) => ({
					id: row.id,
					programDayId: day.id,
					day: row.day,
					at: row.at,
					done: row.is_done,
				})),
				now,
			)[0]
		: undefined;
	if (due?.status === "done" || due?.status === "week_done")
		return state({ kind: "done" });
	if (due?.status === "waiting" && due.availableAt !== null)
		return state({ kind: "wait", until: due.availableAt }, due.availableAt);
	const repeatAt = last ? last.at + REPEAT_AFTER_MS : 0;
	if (repeatAt > now.getTime()) return state({ kind: "done" }, repeatAt);

	const look = (reason: LookReason) => state({ kind: "look", reason });
	if (!day.isQuick) return look("guided");
	if (!active) return look("inactive");
	if (input.watchHolds) return look("watch");
	if (done.length === 0) return look("first");
	if (
		!done.some(
			(row) =>
				new Date(row.date_session).getTime() >
				new Date(day.changedAt).getTime(),
		)
	)
		return look("changed");
	if (input.needsVariant) return look("variant");
	return state({ kind: "confirm" });
}

/** Why there is no one-tap answer, in a sentence; null when the button says enough */
export function lookText(reason: LookReason): string | null {
	switch (reason) {
		case "watch":
			return "Un point de vigilance est en cours : lis sa consigne avant de continuer.";
		case "first":
			return "Première fois : regarde les exercices avant de commencer.";
		case "changed":
			return "Cette routine a changé : regarde-la avant de la refaire.";
		case "variant":
			return "Le lieu choisi change un exercice.";
		case "guided":
		case "inactive":
			return null;
	}
}
