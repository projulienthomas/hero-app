// The target of a goal (ADR-0010): how the app follows it, stored in goals.target_config. The keys
// are those of a pathway criterion, so the same engine evaluates both (lib/pathway/criteria.ts).
// manual: only the user says the goal is reached. indicator: a rule on an indicator of the journal.
// sessions: a count of sessions, of active days, or an adherence. stage: a stage of a pathway reached.
// performance: reserved, nothing reads it yet. Pure, unit-tested with `npm test`.
import { z } from "zod";

import type {
	CriterionAggregate,
	CriterionComparator,
	SessionMeasure,
} from "../pathway/model.ts";

export type GoalHorizon = "short" | "medium" | "long";
export type GoalTargetKind =
	| "manual"
	| "indicator"
	| "stage"
	| "sessions"
	| "performance";

export const HORIZONS: GoalHorizon[] = ["short", "medium", "long"];

export const HORIZON_LABELS: Record<GoalHorizon, string> = {
	short: "Court terme",
	medium: "Moyen terme",
	long: "Long terme",
};

/** The kinds a user can pick; performance is reserved */
export const TARGET_KINDS: Exclude<GoalTargetKind, "performance">[] = [
	"manual",
	"indicator",
	"sessions",
	"stage",
];

export const TARGET_KIND_LABELS: Record<GoalTargetKind, string> = {
	manual: "Je le confirme moi-même",
	indicator: "Un indicateur du journal",
	sessions: "Des séances",
	stage: "Une étape d’un parcours",
	performance: "Une performance",
};

export const TITLE_MAX = 120;
export const NOTE_MAX = 4000;
/** The longest window a goal reads, as a pathway criterion */
export const WINDOW_MAX = 365;

export type IndicatorTarget = {
	indicator_id: string;
	aggregate: CriterionAggregate;
	comparator: CriterionComparator;
	threshold: number;
	window_days: number;
	min_entries: number;
	/** With matching_days: how many days at least */
	count_min?: number | null;
};

export type SessionsTarget = {
	session_measure: SessionMeasure;
	/** Sessions or active days at least (sessions, active_days) */
	count_min?: number | null;
	/** A percentage (adherence) */
	threshold?: number | null;
	/** null: since the goal was created */
	window_days?: number | null;
	/** null: every program day of the plan */
	program_day_id?: string | null;
};

export type StageTarget = { pathway_id: string; stage_id: string };

export type GoalTarget =
	| { kind: "manual" }
	| { kind: "indicator"; config: IndicatorTarget }
	| { kind: "sessions"; config: SessionsTarget }
	| { kind: "stage"; config: StageTarget }
	| { kind: "performance" };

const window = z.number().int().min(1).max(WINDOW_MAX);

const indicatorSchema = z.object({
	indicator_id: z.string().min(1),
	aggregate: z.enum(["average", "sum", "min", "max", "matching_days"]),
	comparator: z.enum(["lte", "gte"]),
	threshold: z.number().finite(),
	window_days: window,
	min_entries: z.number().int().min(1).max(WINDOW_MAX),
	count_min: z.number().int().min(1).max(WINDOW_MAX).nullish(),
});

const sessionsSchema = z.object({
	session_measure: z.enum(["sessions", "active_days", "adherence"]),
	count_min: z.number().int().min(1).max(10000).nullish(),
	threshold: z.number().min(1).max(100).nullish(),
	window_days: window.nullish(),
	program_day_id: z.string().min(1).nullish(),
});

const stageSchema = z.object({
	pathway_id: z.string().min(1),
	stage_id: z.string().min(1),
});

/** The target of a goal row, or null when its config does not have the shape its kind asks for */
export function parseTarget(
	kind: GoalTargetKind,
	config: unknown,
): GoalTarget | null {
	switch (kind) {
		case "manual":
			return { kind };
		case "performance":
			return { kind };
		case "indicator": {
			const parsed = indicatorSchema.safeParse(config);
			return parsed.success ? { kind, config: parsed.data } : null;
		}
		case "sessions": {
			const parsed = sessionsSchema.safeParse(config);
			return parsed.success ? { kind, config: parsed.data } : null;
		}
		case "stage": {
			const parsed = stageSchema.safeParse(config);
			return parsed.success ? { kind, config: parsed.data } : null;
		}
	}
}

/** What goals.target_config holds for a target */
export function configOf(target: GoalTarget): Record<string, unknown> {
	return "config" in target ? { ...target.config } : {};
}
