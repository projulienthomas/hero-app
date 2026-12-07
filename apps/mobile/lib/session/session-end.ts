// When a finished session ended: what a cadence's minimum delay counts from (lib/pathway/model.ts reads
// `ended_at`, else the session's date). Pure, unit-tested with `npm test`.

/** Past this long after its start, a session finished now was not being done now (typed in later) */
export const LIVE_SESSION_MAX_MS = 6 * 60 * 60 * 1000;

/**
 * The end time to record when a session is marked done at `now`: now, when the session started (its
 * guided start, else its date) earlier the same stretch of training. A session finished long after its
 * start, or dated in the future, gets none: its date stays what the cadence counts from.
 */
export function sessionEndTime(
	session: { date_session: string; started_at: string | null },
	now: Date,
): string | null {
	const start = new Date(session.started_at ?? session.date_session).getTime();
	if (Number.isNaN(start)) return null;
	const elapsed = now.getTime() - start;
	return elapsed >= 0 && elapsed <= LIVE_SESSION_MAX_MS
		? now.toISOString()
		: null;
}
