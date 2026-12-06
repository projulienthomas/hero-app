// The facts the home screen, the day-by-day view and the pathways compute from: sessions reduced to
// their local day and whether they are done, the program days with their cadence, and the rows of a
// pathway (ADR-0004) as the engine reads them. A program day linked to stages is only expected while
// one of them is current. Pure, unit-tested with `npm test`.
import { dayKeyOf } from "../journal/dates.ts";
import type { PathwayState } from "./position.ts";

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
	/** Set when the program is archived: its days are no longer expected (missing: not archived) */
	archived_at?: string | null;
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

/** Which program days a stage asks for (a pathway_stage_days row fits) */
export type StageDay = { stage_id: string; program_day_id: string };

/**
 * The program days expected now, in the programs' and the days' order. The days of an archived
 * program are never expected. A day linked to no stage is always expected. A day linked to stages is
 * expected only while one of them is current, from the day it was entered; otherwise it is left out.
 */
export function activeDays(
	programs: CadenceProgram[],
	stageDays: StageDay[] = [],
	states: Pick<PathwayState, "status" | "stageId" | "enteredOn">[] = [],
): ActiveDay[] {
	const enteredOn = new Map<string, DayKey>();
	for (const state of states) {
		if (state.status === "active" && state.stageId && state.enteredOn) {
			enteredOn.set(state.stageId, state.enteredOn);
		}
	}
	const stagesOf = new Map<string, string[]>();
	for (const link of stageDays) {
		stagesOf.set(link.program_day_id, [
			...(stagesOf.get(link.program_day_id) ?? []),
			link.stage_id,
		]);
	}

	const current = programs.filter((program) => !program.archived_at);
	return current.flatMap((program) =>
		[...program.program_days]
			.sort((a, b) => a.position - b.position)
			.flatMap((day): ActiveDay[] => {
				const stages = stagesOf.get(day.id);
				let activeSince: DayKey | null = null;
				if (stages) {
					const entered = stages
						.map((stageId) => enteredOn.get(stageId))
						.filter((key): key is DayKey => key !== undefined)
						.sort();
					if (entered.length === 0) return [];
					activeSince = entered[0];
				}
				// A program list kept on the device by an earlier build has no cadence: free until refetched
				const cadence = day.cadence ?? "free";
				return [
					{
						id: day.id,
						name: day.name,
						programId: program.id,
						programName: program.name,
						cadence,
						count: cadence === "free" ? null : (day.cadence_count ?? null),
						minGapHours: day.min_gap_hours ?? null,
						activeSince,
					},
				];
			}),
	);
}

/**
 * Every program day, for the criteria of a pathway and the names they show: the days of a current
 * program as activeDays gives them without the stages, then those of archived programs, kept so a
 * criterion naming one still shows its name and counts its done sessions, but free: an archived day
 * expects nothing, so its adherence has nothing left to measure.
 */
export function criteriaDays(programs: CadenceProgram[]): ActiveDay[] {
	const archived = programs.filter((program) => program.archived_at);
	return [
		...activeDays(programs),
		...archived.flatMap((program) =>
			[...program.program_days]
				.sort((a, b) => a.position - b.position)
				.map(
					(day): ActiveDay => ({
						id: day.id,
						name: day.name,
						programId: program.id,
						programName: program.name,
						cadence: "free",
						count: null,
						minGapHours: null,
						activeSince: null,
					}),
				),
		),
	];
}

// Pathways ----------------------------------------------------------------------------------------

export type TransitionKind =
	| "start"
	| "advance"
	| "retreat"
	| "jump"
	| "finish";

/** A stage of a pathway (a pathway_stages row fits) */
export type Stage = {
	id: string;
	position: number;
	name: string;
	/** Indicative length in days: shown, never read to decide */
	expected_days: number | null;
};

/** A dated change of stage (a pathway_transitions row fits) */
export type Transition = {
	id: string;
	from_stage_id: string | null;
	/** null for a finish, or once the stage was deleted */
	to_stage_id: string | null;
	to_stage_name: string | null;
	kind: TransitionKind;
	effective_on: DayKey;
	created_at: string;
};

export type CriterionRole = "advance" | "watch";
export type CriterionKind = "indicator" | "sessions" | "min_days" | "manual";
export type CriterionAggregate =
	| "average"
	| "sum"
	| "min"
	| "max"
	| "matching_days";
export type CriterionComparator = "lte" | "gte";
export type SessionMeasure = "sessions" | "active_days" | "adherence";

/** One typed rule of a pathway (a pathway_criteria row fits) */
export type Criterion = {
	id: string;
	/** null: a watch rule of every stage */
	stage_id: string | null;
	/** An "at least k of n" group of the stage */
	group_id: string | null;
	role: CriterionRole;
	kind: CriterionKind;
	position: number;
	label: string | null;
	indicator_id: string | null;
	aggregate: CriterionAggregate | null;
	comparator: CriterionComparator | null;
	threshold: number | null;
	reference: "value" | "baseline";
	window_days: number | null;
	count_min: number | null;
	count_max: number | null;
	min_entries: number | null;
	/** null: every program day linked to the stage */
	program_day_id: string | null;
	session_measure: SessionMeasure | null;
	watch_action: "alert" | "retreat" | null;
	/** Set by the user only */
	confirmed_on: DayKey | null;
};

/** "At least min_met of these criteria" (a pathway_criterion_groups row fits) */
export type CriterionGroup = {
	id: string;
	stage_id: string;
	position: number;
	label: string | null;
	min_met: number;
};
