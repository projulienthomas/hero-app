// The history of the sessions: which ones are worth a row. A session opened by mistake, never finished
// and without any exercise, says nothing of what was done: it is kept, but set aside. Pure,
// unit-tested with `npm test`.
import { dayKeyOf } from "../journal/dates.ts";

export type HistorySession = {
	date_session: string;
	is_done: boolean;
	logged_exercises: { count: number }[];
};

const exercisesOf = (session: HistorySession) =>
	session.logged_exercises[0]?.count ?? 0;

const isToday = (session: HistorySession, today: string) =>
	dayKeyOf(new Date(session.date_session)) === today;

/**
 * Not finished, nothing logged, and not today's: today's may have sets still on the phone
 * (ADR-0002)
 */
export function isEmptySession(session: HistorySession, today: string) {
	return (
		!session.is_done && exercisesOf(session) === 0 && !isToday(session, today)
	);
}

export function splitHistory<T extends HistorySession>(
	sessions: T[],
	today: string,
): { shown: T[]; empty: T[] } {
	return {
		shown: sessions.filter((session) => !isEmptySession(session, today)),
		empty: sessions.filter((session) => isEmptySession(session, today)),
	};
}

/** What a row says of a session not finished; null for a finished one */
export function unfinishedText(
	session: HistorySession,
	today: string,
): string | null {
	if (session.is_done) return null;
	if (isToday(session, today)) return "En cours";
	return exercisesOf(session) === 0 ? "Rien de noté" : "Pas terminée";
}
