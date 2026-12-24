// The facts the home screen, the day-by-day view and the pathways compute from: sessions reduced to
// their local day and whether they are done, the program days with their cadence, and the rows of a
// pathway (ADR-0004) as the engine reads them. A program day linked to stages is only expected while
// one of them is current. Pure, unit-tested with `npm test`.
import { dayKeyOf } from "../journal/dates.ts";
import { isWithinTolerance } from "../session/tolerance.ts";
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

/** One working set as a performance criterion reads it */
export type PerformanceSet = {
	reps: number;
	/** The seconds of a timed set; null otherwise */
	seconds: number | null;
	/** 0 when done without a load */
	weight: number;
};

/** A movement done once: its working sets and the local day it was done */
export type PerformanceFact = {
	movementId: string;
	/**
	 * The movement of the slot it was done for, when it was done as one of that slot's variants
	 * (ADR-0013): a criterion on the slot's movement counts it. Absent otherwise.
	 */
	slotMovementId?: string | null;
	/** The local day of its session, or of when it was recorded without one */
	day: DayKey;
	sets: PerformanceSet[];
	/**
	 * Whether the feel noted for it stays within its slot's tolerance (lib/session/tolerance.ts): true
	 * without a tolerance, false when the feel goes past it or was not noted. Missing: true.
	 */
	withinTolerance?: boolean;
};

/** The columns of a logged exercise these modules read (a database row with its sets fits) */
export type PerformanceRow = {
	movement_id: string;
	/** Two logged exercises of one movement in one session read as one performance */
	session_id: string | null;
	created_at: string;
	sessions: { date_session: string } | null;
	/** The slot it was logged for: its movement (a variant counts for it) and its tolerance; absent in older callers */
	slot?: { movement_id?: string; tolerance?: unknown } | null;
	logged_sets: {
		set_order: number;
		kind: string;
		side: string | null;
		reps: number;
		weight: number;
		duration_seconds: number | null;
	}[];
	/** The feel noted for the exercise (missing: not read) */
	feel?: unknown;
};

/**
 * Each logged exercise as a performance on its local day (through dayKeyOf, as sessions are): its
 * working sets in order, the exercises of one movement in one session as one. A unilateral set counts once, by its left side, unless only the right side
 * was done (as setsToArrays does for the targets). It stays within the tolerance only when every
 * exercise of it does (lib/session/tolerance.ts).
 */
export function performanceFacts(rows: PerformanceRow[]): PerformanceFact[] {
	type Group = {
		movementId: string;
		slotMovementId: string | null;
		day: DayKey;
		sets: PerformanceRow["logged_sets"];
		withinTolerance: boolean;
	};
	const bySession = new Map<string, Group>();
	const groups: Group[] = [];
	for (const row of rows) {
		const working = row.logged_sets.filter((set) => set.kind === "working");
		const key = row.session_id ? `${row.session_id}:${row.movement_id}` : null;
		const same = key ? bySession.get(key) : undefined;
		const within = isWithinTolerance(row.slot?.tolerance ?? null, row.feel);
		if (same) {
			same.sets.push(...working);
			same.withinTolerance &&= within;
			continue;
		}
		const slotMovement = row.slot?.movement_id ?? null;
		const group = {
			movementId: row.movement_id,
			slotMovementId: slotMovement !== row.movement_id ? slotMovement : null,
			day: dayKeyOf(new Date(row.sessions?.date_session ?? row.created_at)),
			sets: [...working],
			withinTolerance: within,
		};
		if (key) bySession.set(key, group);
		groups.push(group);
	}
	// The side is chosen once per performance, over all its sets
	return groups.map((group) => {
		const done = (set: PerformanceRow["logged_sets"][number]) =>
			(set.duration_seconds ?? set.reps) > 0;
		const left = group.sets.filter((set) => set.side !== "right");
		const right = group.sets.filter((set) => set.side === "right");
		const side = !left.some(done) && right.some(done) ? right : left;
		return {
			movementId: group.movementId,
			...(group.slotMovementId ? { slotMovementId: group.slotMovementId } : {}),
			day: group.day,
			sets: side.map((set) => ({
				reps: set.reps,
				seconds: set.duration_seconds,
				weight: set.weight,
			})),
			withinTolerance: group.withinTolerance,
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
	/** The plan the program is in, with its pathways (ADR-0011); null or missing: in no plan */
	plan_id?: string | null;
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
 *
 * A day with a cadence linked to no stage waits too when its program shares a plan with pathways and
 * none of them has started: importing a plan must make nothing due. Once one starts, the day is
 * expected from that start. A program in no plan, or in a plan without a pathway, never waits.
 */
export function activeDays(
	programs: CadenceProgram[],
	stageDays: StageDay[] = [],
	states: (Pick<PathwayState, "status" | "stageId" | "enteredOn"> & {
		startedOn?: DayKey | null;
		planId?: string | null;
	})[] = [],
): ActiveDay[] {
	// The first start of each plan's pathways; null while none has started
	const planStart = new Map<string, DayKey | null>();
	for (const state of states) {
		if (!state.planId) continue;
		const known = planStart.get(state.planId) ?? null;
		const day = state.startedOn ?? null;
		planStart.set(
			state.planId,
			known !== null && (day === null || known < day) ? known : day,
		);
	}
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
				if (!stages && cadence !== "free" && program.plan_id) {
					const start = planStart.get(program.plan_id);
					if (start === null) return [];
					activeSince = start ?? null;
				}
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
export type CriterionKind =
	| "indicator"
	| "sessions"
	| "min_days"
	| "manual"
	| "performance"
	/** Episode days: a listed watch rule triggered, or a yes / no indicator at « oui » */
	| "episode";
/** What the target of a performance criterion is about */
export type PerformanceMetric = "reps" | "duration" | "weight";
/** How a criterion compared to the baseline reads the difference: in the indicator's unit, or in % */
export type ReferenceMode = "absolute" | "percent";
export type CriterionAggregate =
	| "average"
	| "sum"
	| "min"
	| "max"
	| "matching_days"
	/** The condition holds count_min days in a row */
	| "consecutive_days"
	/** An episode: the episodes that began in the window */
	| "starts";
/** How a rolling reference sums up its days */
export type ReferenceStat = "mean" | "median";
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
	/** absolute when missing (a row read before the column existed) */
	reference_mode?: ReferenceMode;
	/** A performance criterion: the movement whose working sets are read */
	movement_id?: string | null;
	perf_metric?: PerformanceMetric | null;
	/** Sets of one session that must reach the target */
	perf_sets?: number | null;
	/** reps: the target; duration and weight: none, or the reps a set needs at least */
	perf_reps?: number | null;
	/** weight: the target; reps and duration: none, or the load a set needs at least */
	perf_weight?: number | null;
	/** duration: the target, in seconds */
	perf_duration_seconds?: number | null;
	/** The movement's name, when read with the criterion */
	movement?: { name: string } | null;
	/** A rolling reference: the days read before the window (null or missing: the pathway's period) */
	reference_days?: number | null;
	/** The mean (null or missing) or the median of the reference's values */
	reference_stat?: ReferenceStat | null;
	/** A yes / no indicator: the days it is « oui » are left out of the reference */
	exclude_indicator_id?: string | null;
	/** A rolling reference capped at the mean of the pathway's period plus this offset */
	reference_cap_plus?: number | null;
	/** A rolling reference read this many days further back than the days just before the window */
	reference_offset_days?: number | null;
	/** An episode: the watch rules of the pathway whose triggered days are episode days */
	episode_rule_ids?: string[] | null;
	/** Days in a row: the condition that ends a triggered state, held end_count days in a row */
	end_comparator?: CriterionComparator | null;
	end_threshold?: number | null;
	end_count?: number | null;
	/** A performance: only a session whose feel stays within the slot's tolerance counts */
	perf_within_tolerance?: boolean;
};

/** "At least min_met of these criteria" (a pathway_criterion_groups row fits) */
export type CriterionGroup = {
	id: string;
	stage_id: string;
	position: number;
	label: string | null;
	min_met: number;
};
