// The sessions the phone knows better than the server, laid over a list read from it: one started or
// finished here and not sent yet reads as it is, and a session opened then left without anything done is
// not « en cours ». Pure, unit-tested with `npm test`.
import { dayKeyOf } from "../journal/dates.ts";
import { hasWork, type SessionDraft } from "./draft.ts";

type Row = {
	id: string;
	program_day_id: string | null;
	date_session: string;
	ended_at: string | null;
	is_done: boolean;
	label: string | null;
	exercise_count?: number;
};

/** `from` and `to`: the local days of the list, both included */
export function withLocalSessions<R extends Row>(
	rows: R[],
	drafts: SessionDraft[],
	from: string,
	to: string,
): (R | Row)[] {
	const byId = new Map(
		drafts
			.filter((draft) => hasWork(draft) || draft.discarded)
			.map((draft) => [draft.sessionId, draft]),
	);
	const known = rows.flatMap((row): (R | Row)[] => {
		const draft = byId.get(row.id);
		if (draft?.discarded) return [];
		if (!draft?.finishedAt || row.is_done) return [row];
		return [{ ...row, is_done: true, ended_at: draft.finishedAt }];
	});
	const ids = new Set(rows.map((row) => row.id));
	const added = [...byId.values()].flatMap((draft): Row[] => {
		const session = draft.session;
		if (!session || draft.discarded || ids.has(draft.sessionId)) return [];
		const day = dayKeyOf(new Date(session.dateSession));
		if (day < from || day > to) return [];
		return [
			{
				id: draft.sessionId,
				program_day_id: session.dayId,
				date_session: session.dateSession,
				ended_at: draft.finishedAt ?? null,
				is_done: Boolean(draft.finishedAt),
				label: session.label,
				exercise_count: Object.keys(draft.exercises).length,
			},
		];
	});
	return [...known, ...added].sort((a, b) =>
		a.date_session.localeCompare(b.date_session),
	);
}

/** Open on the server without an exercise, and nothing done on this phone: opened, then left */
export function isEmptySession(
	row: { id: string; is_done: boolean; logged_exercises: { count: number }[] },
	drafts: SessionDraft[],
): boolean {
	return (
		!row.is_done &&
		(row.logged_exercises[0]?.count ?? 0) === 0 &&
		!drafts.some((draft) => draft.sessionId === row.id && hasWork(draft))
	);
}
