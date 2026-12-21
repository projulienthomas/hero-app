import type { Enums, Tables } from "@/types/database";

export type Profile = Tables<"profiles">;
export type Movement = Tables<"movements">;
export type MovementImageSource = Tables<"movement_image_sources">;
export type Session = Tables<"sessions">;
export type LoadType = Enums<"load_type">;
export type DayCadence = Enums<"day_cadence">;
export type ExecutionMode = Enums<"execution_mode">;
export type ProgressionRule = Enums<"progression_rule">;
export type LoadRule = Enums<"load_rule">;
export type SetKind = Enums<"set_kind">;
export type FinisherKind = Enums<"finisher_kind">;
export type MovementMeasure = Enums<"movement_measure">;
export type SetPrescriptionRow = Tables<"set_prescriptions">;
export type IndicatorRow = Tables<"indicators">;
// One value of the journal: an indicator on a calendar day ('yyyy-MM-dd')
export type IndicatorEntry = Pick<
	Tables<"indicator_entries">,
	"indicator_id" | "entry_date" | "value_number" | "value_text"
> &
	Partial<Pick<Tables<"indicator_entries">, "value_choices">>;

export type LoggedSet = Pick<
	Tables<"logged_sets">,
	"set_order" | "weight" | "reps" | "kind" | "side" | "duration_seconds"
> &
	Partial<
		Pick<
			Tables<"logged_sets">,
			| "hold_seconds"
			| "distance_m"
			| "effort"
			| "completed_at"
			| "target_weight"
			| "target_rep_min"
			| "target_rep_max"
			| "target_reason"
		>
	>;

export type SlotAlternative = {
	position: number;
	reason: Enums<"alternative_reason"> | null;
	movement: Movement;
} & Partial<
	Pick<
		Tables<"slot_alternatives">,
		"label" | "set_count" | "rep_min" | "rep_max" | "hold_seconds" | "load_kg"
	>
>;

export type PlaceRow = Tables<"places">;

export type Slot = Tables<"slots"> & {
	movement: Movement;
	/** Switch finisher: the easier movement */
	finisher_movement: Movement | null;
	alternatives: SlotAlternative[];
	set_prescriptions: SetPrescriptionRow[];
};

export type ProgramDay = Tables<"program_days"> & { slots: Slot[] };

export type Program = Tables<"programs"> & { program_days: ProgramDay[] };

// A program as listed to pick one, or one of its days: no slots, only how many each day has
export type ProgramListItem = Pick<
	Tables<"programs">,
	"id" | "name" | "created_at" | "archived_at"
> & {
	/** The plan of the program (ADR-0011); missing in a list kept on the device by an earlier build */
	plan_id?: string | null;
	program_days: (Pick<
		ProgramDay,
		| "id"
		| "name"
		| "position"
		| "cadence"
		| "cadence_count"
		| "min_gap_hours"
		| "execution_mode"
	> & {
		slots: { count: number }[];
	})[];
};

export type Trophy = Tables<"trophies"> & {
	movement: Pick<Movement, "name"> | null;
};

export type LoggedExercise = Tables<"logged_exercises"> & {
	logged_sets: LoggedSet[];
	movement: Movement;
};

export type LoggedExerciseWithSession = LoggedExercise & {
	sessions: Pick<Session, "id" | "date_session"> | null;
	/** Its slot's effort tolerance (lib/session/tolerance.ts); missing in a copy kept by an older build */
	slot?: Pick<Tables<"slots">, "tolerance"> | null;
};

export type SessionWithExercises = Session & {
	program_day: Pick<
		ProgramDay,
		"id" | "name" | "program_id" | "execution_mode"
	> | null;
	logged_exercises: LoggedExercise[];
};

// A session as the home screen and the day-by-day view read it: its day, whether it is done
export type SessionRangeItem = Pick<
	Session,
	"id" | "program_day_id" | "date_session" | "ended_at" | "is_done" | "label"
> & {
	/** Exercises logged in it; absent from a list kept by an older build */
	exercise_count?: number;
};

export type SessionListItem = Pick<
	Session,
	"id" | "date_session" | "label" | "is_done" | "comment"
> & {
	logged_exercises: { count: number }[];
};

// A movement done without any load: its sets are logged at 0 kg and have no load to enter or target
export function hasNoLoad(movement: Pick<Movement, "load_type">) {
	return movement.load_type === "none";
}

// Working sets as parallel arrays, ordered by set_order (shape the screens and charts use). A
// unilateral set is logged once per side: the left side stands for the set, unless nothing was
// performed on it (only the right side done), when the right side does.
export function setsToArrays(sets: LoggedSet[]) {
	const working = sets.filter((set) => set.kind === "working");
	// A timed set counts its seconds where a set counts its reps (the engine treats both the same way)
	const count = (set: LoggedSet) => set.duration_seconds ?? set.reps;
	const left = working.filter((set) => set.side !== "right");
	const right = working.filter((set) => set.side === "right");
	const side =
		!left.some((set) => count(set) > 0) && right.some((set) => count(set) > 0)
			? right
			: left;
	const ordered = [...side].sort((a, b) => a.set_order - b.set_order);
	return {
		reps: ordered.map(count),
		weights: ordered.map((set) => set.weight),
		/** The top of the range the app proposed for each set; null when none was kept */
		targets: ordered.map((set) => set.target_rep_max ?? null),
	};
}

// A slot's sets as "6-8" labels, for screens that show the prescription as text
export function prescriptionLabels(slot: Pick<Slot, "set_prescriptions">) {
	return [...slot.set_prescriptions]
		.sort((a, b) => a.position - b.position)
		.map((p) => {
			if (p.rep_min === null || p.rep_max === null) return p.label ?? "";
			return p.rep_min === p.rep_max
				? String(p.rep_min)
				: `${p.rep_min}-${p.rep_max}`;
		});
}

// Pathways (ADR-0004)
export type PathwayRow = Tables<"pathways">;
export type StageRow = Tables<"pathway_stages">;
export type CriterionRow = Tables<"pathway_criteria">;
export type CriterionGroupRow = Tables<"pathway_criterion_groups">;
export type TransitionRow = Tables<"pathway_transitions">;
export type ReminderRow = Tables<"pathway_reminders">;
export type TransitionKind = Enums<"transition_kind">;

// A pathway with everything the screens read: its stages in order with their program days, the
// groups and criteria of every stage, and its transitions in the order they happened
export type PathwayDetail = PathwayRow & {
	stages: (StageRow & { day_ids: string[] })[];
	groups: CriterionGroupRow[];
	/** With the name of a performance criterion's movement */
	criteria: (CriterionRow & { movement: { name: string } | null })[];
	transitions: TransitionRow[];
	/** By day after the start */
	reminders: ReminderRow[];
};

// Plans and goals (ADR-0011)
export type PlanRow = Tables<"plans">;
export type GoalRow = Tables<"goals">;
