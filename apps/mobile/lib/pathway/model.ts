// The facts the home screen and the day-by-day view compute from: sessions reduced to their local day
// and whether they are done, and the program days with their cadence. Pure, unit-tested with
// `npm test`. Pathways (stages that activate days) come later: every day is active for now.
import { dayKeyOf } from "../journal/dates.ts";

/** A local calendar day, 'yyyy-MM-dd' (see lib/journal/dates.ts) */
export type DayKey = string;

/** The columns of a session these modules read (a database row fits) */
export type SessionRow = {
	id: string;
	program_day_id: string | null;
	date_session: string;
	ended_at: string | null;
	is_done: boolean;
};

export type SessionFact = {
	id: string;
	programDayId: string | null;
	/** The local day of date_session */
	day: DayKey;
	/** When the session counts as done, in ms: its end, or its date without one */
	at: number;
	/** Only a done session counts; one started and not finished is "in progress" */
	done: boolean;
};

/** The day of a session in the device's time zone (through dayKeyOf): the screens read it from here */
export function sessionFacts(rows: SessionRow[]): SessionFact[] {
	return rows.map((row) => {
		const date = new Date(row.date_session);
		return {
			id: row.id,
			programDayId: row.program_day_id,
			day: dayKeyOf(date),
			at: row.ended_at ? new Date(row.ended_at).getTime() : date.getTime(),
			done: row.is_done,
		};
	});
}

export type Cadence = "free" | "per_day" | "per_week";

/** A program day as listed with its cadence (a row of usePrograms fits) */
export type CadenceProgram = {
	id: string;
	name: string;
	program_days: {
		id: string;
		name: string;
		position: number;
		cadence: Cadence;
		cadence_count: number | null;
		min_gap_hours: number | null;
	}[];
};

export type ActiveDay = {
	id: string;
	name: string;
	programId: string;
	programName: string;
	cadence: Cadence;
	/** Sessions expected a day (per_day) or a week (per_week); null when free */
	count: number | null;
	minGapHours: number | null;
	/** First day the program day is expected; null: always */
	activeSince: DayKey | null;
};

/** Every program day of every program, in the programs' and the days' order */
export function activeDays(programs: CadenceProgram[]): ActiveDay[] {
	return programs.flatMap((program) =>
		[...program.program_days]
			.sort((a, b) => a.position - b.position)
			.map((day) => {
				// A program list kept on the device by an earlier build has no cadence: free until refetched
				const cadence = day.cadence ?? "free";
				return {
					id: day.id,
					name: day.name,
					programId: program.id,
					programName: program.name,
					cadence,
					count: cadence === "free" ? null : (day.cadence_count ?? null),
					minGapHours: day.min_gap_hours ?? null,
					activeSince: null,
				};
			}),
	);
}
