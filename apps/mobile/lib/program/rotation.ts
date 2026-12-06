// Which program day comes next: the one after the day of the most recent session of the program, in the
// program's order, wrapping around. Free sessions and sessions of other programs do not count, so each
// of a user's programs has its own next day. Pure, unit-tested with `npm test`.

export type RotationDay = { id: string; position: number };
export type RotationSession = {
	program_day_id: string | null;
	date_session: string;
};

/** Id of the day to suggest, or null when the program has no day */
export function nextProgramDay(
	days: RotationDay[],
	sessions: RotationSession[],
): string | null {
	const ordered = [...days].sort((a, b) => a.position - b.position);
	if (ordered.length === 0) return null;
	const latest = lastSessionByDay(ordered, sessions);
	let lastDayIndex = -1;
	let lastTime = -Infinity;
	ordered.forEach((day, index) => {
		const date = latest.get(day.id);
		const time = date ? new Date(date).getTime() : -Infinity;
		if (time > lastTime) {
			lastTime = time;
			lastDayIndex = index;
		}
	});
	return ordered[(lastDayIndex + 1) % ordered.length].id;
}

/** Date of the most recent session of each day of the program (days never done are absent) */
export function lastSessionByDay(
	days: RotationDay[],
	sessions: RotationSession[],
): Map<string, string> {
	const ids = new Set(days.map((d) => d.id));
	const latest = new Map<string, string>();
	for (const session of sessions) {
		const dayId = session.program_day_id;
		if (!dayId || !ids.has(dayId)) continue;
		const known = latest.get(dayId);
		if (!known || new Date(session.date_session) > new Date(known)) {
			latest.set(dayId, session.date_session);
		}
	}
	return latest;
}

type ListedProgram = {
	id: string;
	created_at: string;
	archived_at?: string | null;
};

const byAge = (a: ListedProgram, b: ListedProgram) =>
	new Date(a.created_at).getTime() - new Date(b.created_at).getTime() ||
	a.id.localeCompare(b.id);

/**
 * The active program first, then the other current programs from the oldest to the newest, then the
 * archived ones in the same order
 */
export function activeProgramFirst<P extends ListedProgram>(
	programs: P[],
	activeProgramId: string | null,
): P[] {
	return [...programs].sort((a, b) => {
		if (Boolean(a.archived_at) !== Boolean(b.archived_at)) {
			return a.archived_at ? 1 : -1;
		}
		if (a.id === activeProgramId) return -1;
		if (b.id === activeProgramId) return 1;
		return byAge(a, b);
	});
}

/** The programs not archived, from the oldest to the newest */
export function currentPrograms<P extends ListedProgram>(programs: P[]): P[] {
	return programs.filter((program) => !program.archived_at).sort(byAge);
}

/**
 * The program whose next day is suggested: the profile's active program when it is not archived,
 * else the oldest program not archived, else none
 */
export function activeProgramOf<P extends ListedProgram>(
	programs: P[],
	activeProgramId: string | null,
): P | null {
	const current = currentPrograms(programs);
	return (
		current.find((program) => program.id === activeProgramId) ??
		current[0] ??
		null
	);
}

/**
 * What the new session sheet offers: the active program (when set and not archived), then the other
 * current programs from the oldest to the newest. Archived programs are never offered.
 */
export function sessionPrograms<P extends ListedProgram>(
	programs: P[],
	activeProgramId: string | null,
): { active: P | null; others: P[] } {
	const current = currentPrograms(programs);
	const active =
		current.find((program) => program.id === activeProgramId) ?? null;
	return {
		active,
		others: current.filter((program) => program !== active),
	};
}
