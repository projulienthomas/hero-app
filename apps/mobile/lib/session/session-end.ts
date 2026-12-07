// When a finished session ended: what a cadence's minimum delay counts from (lib/pathway/model.ts reads
// `ended_at`, else the session's date). Pure, unit-tested with `npm test`.
import { dayKeyOf } from "../journal/dates.ts";

/** Past this long after its start, a session finished now was not being done now (typed in later) */
export const LIVE_SESSION_MAX_MS = 6 * 60 * 60 * 1000;

/**
 * The end time to record when a session is marked done at `now`: now, when the session is dated today
 * (the device's day) and started (its guided start, else its date) earlier the same stretch of
 * training. `date_session` is the date being saved with it, which the user may just have changed: a
 * session dated another day, finished long after its start, or dated in the future gets none, and its
 * date stays what the cadence counts from.
 */
export function sessionEndTime(
	session: { date_session: string; started_at: string | null },
	now: Date,
): string | null {
	const date = new Date(session.date_session);
	if (Number.isNaN(date.getTime()) || dayKeyOf(date) !== dayKeyOf(now)) {
		return null;
	}
	const start = new Date(session.started_at ?? session.date_session).getTime();
	if (Number.isNaN(start)) return null;
	const elapsed = now.getTime() - start;
	return elapsed >= 0 && elapsed <= LIVE_SESSION_MAX_MS
		? now.toISOString()
		: null;
}
