// The performances of a movement as the engine reads them: newest first by the date of their SESSION
// (a session logged late for an earlier day is not the newest), then by when they were recorded. Pure,
// unit-tested with `npm test`.
import { setsToArrays, type LoggedSet } from "../queries/types.ts";
import type { PerformedSet } from "./engine.ts";

export type PerformanceRow = {
	created_at: string;
	sessions: { date_session: string } | null;
	logged_sets: LoggedSet[];
};

/** When a performance happened: its session's date, else (no session) when it was recorded */
function performedAt(row: PerformanceRow): number {
	return new Date(row.sessions?.date_session ?? row.created_at).getTime();
}

/** Newest first: by session date, then by recording time for two exercises of one day */
export function newestFirst<T extends PerformanceRow>(rows: T[]): T[] {
	return [...rows].sort(
		(a, b) =>
			performedAt(b) - performedAt(a) ||
			new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
	);
}

/** The `limit` newest of two lists read apart (performances in a session, and without one) */
export function newestOf<T extends PerformanceRow>(
	first: T[],
	second: T[],
	limit: number,
): T[] {
	return newestFirst([...first, ...second]).slice(0, limit);
}

/**
 * The working sets of each performance, newest first, in set order; a unilateral set counts once (its
 * left side) and a timed set counts its seconds as reps, as the targets do.
 */
export function performanceHistory(rows: PerformanceRow[]): PerformedSet[][] {
	return newestFirst(rows).map((row) => {
		const { reps, weights, targets } = setsToArrays(row.logged_sets);
		return reps.map((count, i) => ({
			reps: count,
			weight: weights[i],
			// Read by the duration rule only; left out when none was kept, as before
			...(targets[i] !== null ? { targetReps: targets[i] } : {}),
		}));
	});
}
