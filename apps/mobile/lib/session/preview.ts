// What the session screen shows at once while a session loads, read from the lists already in the
// cache (history, home screen, day-by-day view, last session). Pure, unit-tested with `npm test`.
import type { Session, SessionWithExercises } from "../queries/types.ts";

// A session as a cached list holds it: some of its columns, never its exercises
type ListedSession = Partial<Session> & Pick<Session, "id" | "date_session">;

/** The sessions of one cached query: a paged list, a plain list or a single session */
export function listedSessionsOf(data: unknown): ListedSession[] {
	if (Array.isArray(data)) return data;
	if (data && typeof data === "object") {
		if ("pages" in data && Array.isArray(data.pages)) return data.pages.flat();
		if ("id" in data) return [data as ListedSession];
	}
	return [];
}

/**
 * The first cached session with this id and a day, as the session screen reads it; undefined when
 * no list holds it. Only its header is meaningful (name, day, done): no program day, no exercises.
 */
export function sessionPreview(
	id: string,
	cached: unknown[],
): SessionWithExercises | undefined {
	for (const data of cached) {
		const row = listedSessionsOf(data).find(
			(session) =>
				session?.id === id && typeof session.date_session === "string",
		);
		if (row) {
			return {
				id: row.id,
				date_session: row.date_session,
				label: row.label ?? null,
				is_done: row.is_done ?? false,
				program_day_id: row.program_day_id ?? null,
				place_id: row.place_id ?? null,
				comment: row.comment ?? null,
				body_weight: row.body_weight ?? 0,
				started_at: row.started_at ?? null,
				ended_at: row.ended_at ?? null,
				owner_id: row.owner_id ?? "",
				created_at: row.created_at ?? "",
				updated_at: row.updated_at ?? "",
				program_day: null,
				logged_exercises: [],
			};
		}
	}
	return undefined;
}
