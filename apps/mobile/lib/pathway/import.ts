// The file a user imports to set up their own pathways (docs/IMPORT.md): indicators, movements,
// programs with their days and slots, and pathways with their stages, criteria, groups, watch rules
// and history, every reference made by name. The complete JSON export (lib/journal/export.ts) uses
// the same keys and reads back here. This module only checks the shape of the file, with French
// messages that carry the path of what is wrong ("pathways[0].stages[2].criteria[1].window_days : …");
// what the names point to is checked when planning (import-plan.ts). Pure, unit-tested with `npm test`.
import { z } from "zod";

import { isDayKey } from "../journal/dates.ts";
import {
	REMINDER_LABEL_MAX,
	REMINDER_MAX_DAYS,
	REMINDER_NOTE_MAX,
} from "./reminders.ts";
import {
	draftFromIndicator,
	GROUP_MAX_LENGTH,
	HELP_MAX_LENGTH,
	MAX_INTERVAL_DAYS,
	MIN_INTERVAL_DAYS,
	NAME_MAX_LENGTH,
	UNIT_MAX_LENGTH,
	validateDraft,
} from "../journal/indicators.ts";
import {
	LABEL_MAX,
	NAME_MAX,
	NOTE_MAX,
	PERFORMANCE_LIMITS,
} from "./document.ts";

/** The `format` of a file written for the import, and of the complete export */
export const PATHWAY_FORMAT = "hero-app.pathway";
export const EXPORT_FORMAT = "hero-app.export";
/**
 * The version the export writes. 4 added places and their equipment (ADR-0013), a variant's own dose
 * (`label`, `sets`, `rep_min`, `rep_max`, `hold_seconds`, `load_kg` of an alternative) and the `place`
 * of a session. 3 added plans and their goals (ADR-0011), and the `plan` of an
 * indicator, a program or a pathway. 2 added what makes the export read back whole: the sessions' exact
 * time, a set's `completed_at`, `movement_settings` and `stage_deleted` in a history. A file of
 * version 1 (an older export, or a file written by hand) still reads: what it lacks is not restored,
 * or found another way (a session of version 1 is matched by its day).
 */
export const FORMAT_VERSION = 4;
const VERSIONS = [1, 2, 3, 4] as const;

/** A problem of the file, at a path such as "pathways[0].stages[1]" ("" for the whole file) */
export type ImportError = { path: string; message: string };

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().max(max).nullish();
const integer = (min: number, max: number) =>
	z.number().int().min(min).max(max);
const day = z
	.string()
	.refine(isDayKey, { message: "jour attendu au format AAAA-MM-JJ" });

const nameKey = (name: string) => name.trim().toLowerCase();
/** The plan an item belongs to, by its name (ADR-0011); missing: in no plan */
const planRef = text(60).nullish();

// Names unique in a list (case and outer spaces ignored), each duplicate reported at its place
function uniqueNames<T>(
	items: T[] | null | undefined,
	nameOf: (item: T) => string,
	ctx: z.RefinementCtx,
	path: (string | number)[],
	what: string,
) {
	const seen = new Set<string>();
	(items ?? []).forEach((item, i) => {
		const key = nameKey(nameOf(item));
		if (seen.has(key)) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: [...path, i, "name"],
				message: `${what} « ${nameOf(item).trim()} » apparaît deux fois`,
			});
		}
		seen.add(key);
	});
}

// Indicators -------------------------------------------------------------------------------------

const indicatorObject = z
	.object({
		name: text(NAME_MAX_LENGTH),
		type: z.enum(["scale", "number", "yes_no", "choice"]),
		min: z.number().nullish(),
		max: z.number().nullish(),
		unit: optionalText(UNIT_MAX_LENGTH),
		// Trimmed, empty ones dropped, as the indicator form saves them: what is checked is what is written
		choices: z
			.array(z.string())
			.transform((choices) =>
				choices
					.map((choice) => choice.trim())
					.filter((choice) => choice !== ""),
			)
			.nullish(),
		group: optionalText(GROUP_MAX_LENGTH),
		cadence: z.enum(["daily", "weekly", "periodic"]).nullish(),
		/** A periodic indicator: noted every n days */
		interval_days: integer(MIN_INTERVAL_DAYS, MAX_INTERVAL_DAYS).nullish(),
		lower_is_better: z.boolean().nullish(),
		pinned: z.boolean().nullish(),
		archived: z.boolean().nullish(),
		plan: planRef,
		/** A choice: several of its choices can be noted the same day */
		multiple: z.boolean().nullish(),
		/** Asked only on the days a session of this program day was done */
		ask_after: z
			.object({ program: text(200), day: text(200) })
			.strict()
			.nullish(),
		/** Asked only on the days this yes / no indicator is « oui », by name */
		ask_if: text(NAME_MAX_LENGTH).nullish(),
		/** Asked only on the days with a session */
		ask_on_session_day: z.boolean().nullish(),
		/** Asked only from this local day on, and up to that one */
		ask_from: day.nullish(),
		ask_until: day.nullish(),
		/** The user's own explanation of the name, behind the « i » */
		help: z.string().trim().max(HELP_MAX_LENGTH).nullish(),
	})
	.strict();

export type ImportIndicator = z.infer<typeof indicatorObject>;

const indicatorSchema = indicatorObject.superRefine((value, ctx) => {
	if (value.multiple && value.type !== "choice") {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			path: ["multiple"],
			message: "« multiple » ne sert qu’avec le type choice",
		});
		return;
	}
	const conditions = [
		value.ask_after ? "ask_after" : null,
		value.ask_on_session_day ? "ask_on_session_day" : null,
		value.ask_if ? "ask_if" : null,
	].filter((key) => key !== null);
	if (conditions.length > 1) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			path: [conditions[1]],
			message:
				"un indicateur a une seule condition : « ask_after », « ask_on_session_day » ou « ask_if »",
		});
		return;
	}
	if (value.cadence === "periodic" && value.ask_on_session_day) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			path: ["ask_on_session_day"],
			message: "un indicateur « periodic » n’a pas de condition",
		});
		return;
	}
	if (value.ask_if && nameKey(value.ask_if) === nameKey(value.name)) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			path: ["ask_if"],
			message: "un indicateur ne peut pas dépendre de lui-même",
		});
		return;
	}
	if ((value.cadence === "periodic") !== (value.interval_days != null)) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			path: ["interval_days"],
			message:
				value.cadence === "periodic"
					? "un indicateur « periodic » dit tous les combien de jours il se note (« interval_days »)"
					: "« interval_days » ne sert qu’avec la cadence periodic",
		});
		return;
	}
	// The checks of the indicator form, so a file can hold nothing the app would refuse
	const result = validateDraft(
		draftFromIndicator({
			...indicatorValues(value),
			id: "",
			position: 0,
			archived_at: null,
		}),
	);
	if (!result.ok) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			path:
				result.field === "choices"
					? ["choices"]
					: result.field === "window"
						? ["ask_until"]
						: [],
			message: result.message,
		});
	}
});

/** The columns of an indicator of the file (the defaults filled in) */
export function indicatorValues(value: ImportIndicator) {
	return {
		name: value.name.trim(),
		kind: value.type,
		min_value: value.min ?? (value.type === "scale" ? 0 : null),
		max_value: value.max ?? (value.type === "scale" ? 10 : null),
		unit: value.type === "number" ? value.unit?.trim() || null : null,
		choices: value.type === "choice" ? (value.choices ?? []) : [],
		group_name: value.group?.trim() || null,
		cadence: value.cadence ?? "daily",
		interval_days:
			value.cadence === "periodic" ? (value.interval_days ?? null) : null,
		lower_is_better:
			value.type === "choice" ? null : (value.lower_is_better ?? null),
		pinned: value.pinned ?? false,
		multiple: value.type === "choice" && value.multiple === true,
		ask_on_session_day: value.ask_on_session_day === true,
		ask_from: value.ask_from ?? null,
		ask_until: value.ask_until ?? null,
		help: value.help?.trim() || null,
	};
}

// Movements and programs -------------------------------------------------------------------------

const movementSchema = z
	.object({
		name: text(200),
		measure: z.enum(["reps", "duration"]).nullish(),
		load_type: z
			.enum(["external", "bodyweight_plus", "assisted", "none"])
			.nullish(),
		unilateral: z.boolean().nullish(),
		increment_kg: z.number().positive().nullish(),
		notes: optionalText(2000),
	})
	.strict();

export type ImportMovement = z.infer<typeof movementSchema>;

const dayRefSchema = z.object({ program: text(200), day: text(200) }).strict();

export type DayRef = z.infer<typeof dayRefSchema>;

const cadenceSchema = z
	.object({
		kind: z.enum(["free", "per_day", "per_week"]),
		count: z.number().int().nullish(),
		min_gap_hours: integer(1, 336).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		const count = value.count ?? null;
		const problem =
			value.kind === "free"
				? count !== null
					? "une cadence libre n’a pas de « count »"
					: null
				: value.kind === "per_day"
					? count === null || count < 1 || count > 12
						? "« count » va de 1 à 12 séances par jour"
						: null
					: count === null || count < 1 || count > 7
						? "« count » va de 1 à 7 séances par semaine"
						: null;
		if (problem) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["count"],
				message: problem,
			});
		}
	});

export type ImportCadence = z.infer<typeof cadenceSchema>;

const setSchema = z
	.object({
		rep_min: integer(0, 10000).nullish(),
		rep_max: integer(0, 10000).nullish(),
		load_rule: z.enum(["none", "same", "percent", "step"]).nullish(),
		load_value: z.number().nullish(),
		rest_seconds: integer(0, 86400).nullish(),
		label: optionalText(200),
		/** The hold of each rep, in seconds */
		hold_seconds: integer(1, 3600).nullish(),
		distance_m: z.number().positive().nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		if (
			value.rep_min != null &&
			value.rep_max != null &&
			value.rep_max < value.rep_min
		) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["rep_max"],
				message: "« rep_max » ne peut pas être inférieur à « rep_min »",
			});
		}
	});

const finisherSchema = z
	.object({
		type: z.enum(["drop_sets", "cheat_reps", "switch", "mini_sets"]),
		count: integer(1, 10).nullish(),
		load_step_kg: z.number().min(0).nullish(),
		rest_seconds: integer(0, 86400).nullish(),
		movement: text(200).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		if (value.type === "switch" && !value.movement) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["movement"],
				message: "un « switch » a besoin du mouvement vers lequel passer",
			});
		}
	});

const cuesSchema = z
	.object({
		setup: optionalText(4000),
		execution: optionalText(4000),
		feel: optionalText(4000),
		errors: optionalText(4000),
		stop_rule: optionalText(4000),
		progression_note: optionalText(4000),
	})
	.strict();

/** The effort tolerance of a slot (lib/session/tolerance.ts), the user's own limits and words */
const toleranceSchema = z
	.object({
		pain_max: z.number().min(0).max(10).nullish(),
		recovery_minutes: integer(1, 1440).nullish(),
		next_day: z.boolean().nullish(),
		consequence: optionalText(500),
	})
	.strict();

const slotSchema = z
	.object({
		movement: text(200),
		key_lift: z.boolean().nullish(),
		superset_group: integer(1, 100).nullish(),
		progression_rule: z
			.enum(["per_set", "all_sets", "manual", "duration", "volume_then_load"])
			.nullish(),
		/** The duration rule: seconds added once every set held its target */
		progression_step: integer(1, 600).nullish(),
		rest_seconds: integer(0, 86400).nullish(),
		rest_per_side: z.boolean().nullish(),
		tempo: optionalText(40),
		note: optionalText(2000),
		/** The « Consignes » (lib/program/cues.ts) */
		cues: cuesSchema.nullish(),
		/** The effort cap the user wrote, out of 10 */
		effort_cap: z.number().min(0).max(10).nullish(),
		/** The effort tolerance; absent in older files: none */
		tolerance: toleranceSchema.nullish(),
		finisher: finisherSchema.nullish(),
		alternatives: z
			.array(
				z
					.object({
						movement: text(200),
						reason: z
							.enum([
								"preference",
								"equipment",
								"pain",
								"stagnation",
								"connection",
							])
							.nullish(),
						/** A variant's own dose (ADR-0013); a key left out takes the slot's */
						label: optionalText(60),
						sets: integer(1, 20).nullish(),
						rep_min: integer(1, 86400).nullish(),
						rep_max: integer(1, 86400).nullish(),
						hold_seconds: integer(1, 3600).nullish(),
						/** kg, or the band level for an elastic movement */
						load_kg: z.number().min(0).max(1000).nullish(),
					})
					.strict()
					.superRefine((value, ctx) => {
						if (
							value.rep_min != null &&
							value.rep_max != null &&
							value.rep_min > value.rep_max
						) {
							ctx.addIssue({
								code: z.ZodIssueCode.custom,
								path: ["rep_max"],
								message: "doit valoir au moins « rep_min »",
							});
						}
					}),
			)
			.nullish(),
		sets: z.array(setSchema).min(1).max(20).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		if (
			value.progression_step != null &&
			value.progression_rule !== "duration"
		) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["progression_step"],
				message: "« progression_step » ne sert qu’avec la règle duration",
			});
		}
	});

export type ImportSlot = z.infer<typeof slotSchema>;

const programDaySchema = z
	.object({
		name: text(200),
		cadence: cadenceSchema.nullish(),
		/** quick: the day is done as a « Routine express »; absent, a guided session */
		mode: z.enum(["guided", "quick"]).nullish(),
		slots: z.array(slotSchema).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		// A superset is made of two slots or more
		const groups = new Map<number, number>();
		for (const slot of value.slots ?? []) {
			if (slot.superset_group != null) {
				groups.set(
					slot.superset_group,
					(groups.get(slot.superset_group) ?? 0) + 1,
				);
			}
		}
		(value.slots ?? []).forEach((slot, i) => {
			if (
				slot.superset_group != null &&
				groups.get(slot.superset_group) === 1
			) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					path: ["slots", i, "superset_group"],
					message: "un superset réunit au moins deux slots du même jour",
				});
			}
		});
	});

const programSchema = z
	.object({
		name: text(200),
		/** In the export: the active program. Not changed by an import */
		active: z.boolean().nullish(),
		/** true: a new program is created archived. An existing program is never changed */
		archived: z.boolean().nullish(),
		plan: planRef,
		days: z.array(programDaySchema).min(1),
	})
	.strict()
	.superRefine((value, ctx) =>
		uniqueNames(value.days, (d) => d.name, ctx, ["days"], "Le jour"),
	);

export type ImportProgram = z.infer<typeof programSchema>;

// Criteria ---------------------------------------------------------------------------------------

const labelField = optionalText(LABEL_MAX);

const indicatorCriterion = z
	.object({
		kind: z.literal("indicator"),
		indicator: text(NAME_MAX_LENGTH),
		aggregate: z.enum([
			"average",
			"sum",
			"min",
			"max",
			"matching_days",
			"consecutive_days",
		]),
		comparator: z.enum(["lte", "gte"]),
		threshold: z.number(),
		reference: z.enum(["value", "baseline"]).nullish(),
		/** With the baseline: the difference in the indicator's unit (absolute) or in % (percent) */
		reference_mode: z.enum(["absolute", "percent"]).nullish(),
		/** A rolling reference: the days before the window (missing: the pathway's period) */
		reference_days: integer(2, 180).nullish(),
		reference_stat: z.enum(["mean", "median"]).nullish(),
		/** A rolling reference read this many days further back than the days just before the window */
		reference_offset_days: integer(1, 180).nullish(),
		/** A rolling reference capped at the mean of the pathway's period plus baseline_plus */
		reference_cap: z.object({ baseline_plus: z.number() }).strict().nullish(),
		/** A yes / no indicator, by name: its « oui » days are left out of the reference */
		exclude_indicator: text(NAME_MAX_LENGTH).nullish(),
		/** consecutive_days: the condition that ends a triggered state, held end_count days in a row */
		end_comparator: z.enum(["lte", "gte"]).nullish(),
		end_threshold: z.number().nullish(),
		end_count: integer(1, 180).nullish(),
		window_days: integer(1, 180),
		count_min: integer(1, 180).nullish(),
		count_max: integer(0, 180).nullish(),
		min_entries: integer(1, 180),
		label: labelField,
	})
	.strict();

const sessionsCriterion = z
	.object({
		kind: z.literal("sessions"),
		measure: z.enum(["sessions", "active_days", "adherence"]),
		day: dayRefSchema.nullish(),
		count_min: integer(1, 730).nullish(),
		threshold: z.number().nullish(),
		window_days: integer(1, 180).nullish(),
		label: labelField,
	})
	.strict();

const minDaysCriterion = z
	.object({
		kind: z.literal("min_days"),
		count_min: integer(1, 730),
		label: labelField,
	})
	.strict();

const performanceCriterion = z
	.object({
		kind: z.literal("performance"),
		/** A movement of the user or of the library, by name */
		movement: text(200),
		measure: z.enum(["reps", "duration", "weight"]),
		/** Sets of one session that must reach the target (1 when missing) */
		sets: integer(
			PERFORMANCE_LIMITS.sets.min,
			PERFORMANCE_LIMITS.sets.max,
		).nullish(),
		reps: integer(
			PERFORMANCE_LIMITS.reps.min,
			PERFORMANCE_LIMITS.reps.max,
		).nullish(),
		weight: z
			.number()
			.min(PERFORMANCE_LIMITS.weight.min)
			.max(PERFORMANCE_LIMITS.weight.max)
			.nullish(),
		seconds: integer(
			PERFORMANCE_LIMITS.seconds.min,
			PERFORMANCE_LIMITS.seconds.max,
		).nullish(),
		/** Only a session whose feel stays within the slot's tolerance counts */
		within_tolerance: z.boolean().nullish(),
		window_days: integer(1, 180).nullish(),
		label: labelField,
	})
	.strict();

const episodeCriterion = z
	.object({
		kind: z.literal("episode"),
		/** Watch rules of the pathway read from an indicator, by their label: their triggered days */
		rules: z.array(text(LABEL_MAX)).nullish(),
		/** A yes / no indicator, by name: its « oui » days */
		indicator: text(NAME_MAX_LENGTH).nullish(),
		aggregate: z.enum(["matching_days", "consecutive_days", "starts"]),
		window_days: integer(1, 180),
		count_min: integer(1, 180).nullish(),
		count_max: integer(0, 180).nullish(),
		/** The days with something read needed before anything is concluded */
		min_entries: integer(1, 180),
		label: labelField,
	})
	.strict();

const manualCriterion = z
	.object({
		kind: z.literal("manual"),
		label: text(LABEL_MAX),
		/** In the export: the day the user confirmed it. Applied only to a pathway the import creates */
		confirmed_on: day.nullish(),
	})
	.strict();

const advanceCriterion = z.discriminatedUnion("kind", [
	indicatorCriterion,
	sessionsCriterion,
	minDaysCriterion,
	manualCriterion,
	performanceCriterion,
	episodeCriterion,
]);

const groupSchema = z
	.object({
		kind: z.literal("group"),
		min_met: integer(1, 50),
		label: labelField,
		criteria: z.array(advanceCriterion).min(1),
	})
	.strict();

const stageCriterion = z.discriminatedUnion("kind", [
	indicatorCriterion,
	sessionsCriterion,
	minDaysCriterion,
	manualCriterion,
	performanceCriterion,
	episodeCriterion,
	groupSchema,
]);

const watchAction = { action: z.enum(["alert", "retreat"]) };

const watchRule = z.discriminatedUnion("kind", [
	indicatorCriterion.extend(watchAction),
	sessionsCriterion.extend(watchAction),
	episodeCriterion.extend(watchAction),
	manualCriterion.omit({ confirmed_on: true }).extend(watchAction),
]);

export type ImportCriterion = z.infer<typeof advanceCriterion>;
export type ImportGroup = z.infer<typeof groupSchema>;
export type ImportStageCriterion = z.infer<typeof stageCriterion>;
export type ImportWatchRule = z.infer<typeof watchRule>;

// Pathways ---------------------------------------------------------------------------------------

const stageSchema = z
	.object({
		name: text(NAME_MAX),
		expected_days: integer(1, 730).nullish(),
		note: optionalText(NOTE_MAX),
		days: z.array(dayRefSchema).nullish(),
		criteria: z.array(stageCriterion).nullish(),
		watch: z.array(watchRule).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		// A group must be able to be met
		(value.criteria ?? []).forEach((item, i) => {
			if (item.kind === "group" && item.min_met > item.criteria.length) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					path: ["criteria", i, "min_met"],
					message: `le groupe demande ${item.min_met} critères remplis mais n’en contient que ${item.criteria.length}`,
				});
			}
		});
	});

export type ImportStage = z.infer<typeof stageSchema>;

const transitionSchema = z
	.object({
		kind: z.enum(["start", "advance", "retreat", "jump", "finish"]),
		stage: text(NAME_MAX).nullish(),
		/** In the export: the stage was deleted since, `stage` is the name it had */
		stage_deleted: z.boolean().nullish(),
		effective_on: day,
		proposed: z.boolean().nullish(),
		reason: optionalText(2000),
		note: optionalText(500),
	})
	.strict()
	.superRefine((value, ctx) => {
		if (value.kind === "finish" && value.stage) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["stage"],
				message: "une fin de parcours (« finish ») ne va vers aucune étape",
			});
		}
		if (value.kind !== "finish" && !value.stage) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["stage"],
				message: "indique l’étape atteinte",
			});
		}
	});

export type ImportTransition = z.infer<typeof transitionSchema>;

/** A dated checkpoint, due `after_days` days after the pathway's start */
const reminderSchema = z
	.object({
		after_days: integer(0, REMINDER_MAX_DAYS),
		label: text(REMINDER_LABEL_MAX),
		note: optionalText(REMINDER_NOTE_MAX),
		/** In the export: the day the user marked it done */
		done_on: day.nullish(),
	})
	.strict();

const pathwaySchema = z
	.object({
		name: text(NAME_MAX),
		note: optionalText(NOTE_MAX),
		position: integer(0, 1000).nullish(),
		archived: z.boolean().nullish(),
		plan: planRef,
		baseline: z
			.object({ from: day, to: day })
			.strict()
			.refine((value) => value.to >= value.from, {
				message: "« to » ne peut pas précéder « from »",
				path: ["to"],
			})
			.nullish(),
		stages: z.array(stageSchema),
		watch: z.array(watchRule).nullish(),
		history: z.array(transitionSchema).nullish(),
		reminders: z.array(reminderSchema).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		uniqueNames(value.stages, (s) => s.name, ctx, ["stages"], "L’étape");
		const history = value.history ?? [];
		history.forEach((transition, i) => {
			if (i > 0 && transition.effective_on < history[i - 1].effective_on) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					path: ["history", i, "effective_on"],
					message:
						"les passages sont dans l’ordre où ils ont eu lieu : ce jour précède le passage d’avant",
				});
			}
		});
	});

export type ImportPathway = z.infer<typeof pathwaySchema>;

// Journal, movement settings and sessions (the export) ---------------------------------------------

const journalDaySchema = z
	.object({
		date: day,
		/** The indicator's name → its value: a number, true / false, or the text of a choice */
		values: z.record(
			z.union([z.number(), z.boolean(), z.string(), z.array(z.string())]),
		),
	})
	.strict();

export type ImportJournalDay = z.infer<typeof journalDaySchema>;

const movementSettingSchema = z
	.object({
		movement: text(200),
		unilateral: z.boolean().nullish(),
		increment_kg: z.number().positive().max(50).nullish(),
		load_type: z
			.enum(["external", "bodyweight_plus", "assisted", "none"])
			.nullish(),
	})
	.strict();

export type ImportMovementSetting = z.infer<typeof movementSettingSchema>;

const instant = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
	message: "date et heure attendues (ISO 8601)",
});

const loggedSetSchema = z
	.object({
		type: z
			.enum(["warmup", "working", "drop", "cheat", "switch", "mini"])
			.nullish(),
		side: z.enum(["left", "right"]).nullish(),
		load_kg: z.number().min(0),
		reps: integer(0, 10000).nullish(),
		duration_seconds: integer(0, 86400).nullish(),
		hold_seconds: integer(0, 86400).nullish(),
		distance_m: z.number().min(0).nullish(),
		effort: z.number().min(0).max(10).nullish(),
		completed_at: instant.nullish(),
		target: z
			.object({
				load_kg: z.number().min(0).nullish(),
				rep_min: integer(0, 10000).nullish(),
				rep_max: integer(0, 10000).nullish(),
				reason: z
					.enum(["increase", "repeat", "derived", "calibration"])
					.nullish(),
			})
			.strict()
			.superRefine((value, ctx) => {
				if (
					value.rep_min != null &&
					value.rep_max != null &&
					value.rep_max < value.rep_min
				) {
					ctx.addIssue({
						code: z.ZodIssueCode.custom,
						path: ["rep_max"],
						message: "« rep_max » ne peut pas être inférieur à « rep_min »",
					});
				}
			})
			.nullish(),
	})
	.strict();

const loggedExerciseSchema = z
	.object({
		movement: text(200),
		/** The slot's movement this one was done as a variant of (ADR-0013): read by people, not imported */
		variant_of: text(200).nullish(),
		comment: optionalText(200),
		effort: z.number().min(0).max(10).nullish(),
		/** The ressenti (lib/session/feel.ts); other keys are kept */
		feel: z
			.object({
				level: z.enum(["ok", "discomfort", "pain"]).nullish(),
				pain: z.number().min(0).max(10).nullish(),
				note: z.string().max(500).nullish(),
			})
			.passthrough()
			.nullish(),
		sets: z.array(loggedSetSchema).nullish(),
	})
	.strict();

const sessionSchema = z
	.object({
		/** The local day of the session */
		date: day,
		/** The session's exact time (version 2): what tells two sessions of the same day apart */
		date_time: instant.nullish(),
		started_at: instant.nullish(),
		ended_at: instant.nullish(),
		// No length limit in the database: the file holds what the account had
		label: z.string().nullish(),
		program: text(200).nullish(),
		program_day: text(200).nullish(),
		body_weight_kg: z.number().min(0).nullish(),
		/** The name of the place it was done at (ADR-0013) */
		place: text(40).nullish(),
		comment: z.string().nullish(),
		done: z.boolean().nullish(),
		exercises: z.array(loggedExerciseSchema).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		if (Boolean(value.program) !== Boolean(value.program_day)) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: [value.program ? "program_day" : "program"],
				message:
					"« program » et « program_day » vont ensemble : le jour d’un programme",
			});
		}
	});

export type ImportSession = z.infer<typeof sessionSchema>;

// Places (ADR-0013) -----------------------------------------------------------------------------------

const placeSchema = z
	.object({
		name: text(40),
		/** Keys of movements.equipment ('dumbbell', 'bands'…) */
		equipment: z.array(z.string().trim().min(1).max(40)).max(50).nullish(),
		band_levels: integer(1, 20).nullish(),
		dumbbell_min_kg: z.number().gt(0).max(200).nullish(),
		dumbbell_step_kg: z.number().gt(0).max(50).nullish(),
	})
	.strict();

export type ImportPlace = z.infer<typeof placeSchema>;

// Plans and goals (ADR-0011) ------------------------------------------------------------------------

const goalTarget = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("manual") }).strict(),
	z
		.object({
			kind: z.literal("indicator"),
			indicator: text(NAME_MAX_LENGTH),
			aggregate: z.enum(["average", "sum", "min", "max", "matching_days"]),
			comparator: z.enum(["lte", "gte"]),
			threshold: z.number(),
			window_days: integer(1, 365),
			min_entries: integer(1, 365),
			count_min: integer(1, 365).nullish(),
		})
		.strict(),
	z
		.object({
			kind: z.literal("sessions"),
			measure: z.enum(["sessions", "active_days", "adherence"]),
			day: dayRefSchema.nullish(),
			count_min: integer(1, 10000).nullish(),
			threshold: z.number().min(1).max(100).nullish(),
			window_days: integer(1, 365).nullish(),
		})
		.strict(),
	z
		.object({
			kind: z.literal("stage"),
			pathway: text(NAME_MAX),
			stage: text(NAME_MAX),
		})
		.strict(),
	// Reserved: kept as written, not followed by the app yet
	z.object({ kind: z.literal("performance") }).passthrough(),
]);

const goalSchema = z
	.object({
		title: text(120),
		horizon: z.enum(["short", "medium", "long"]),
		note: optionalText(4000),
		target_date: day.nullish(),
		/** When the user said it is reached (ISO 8601) */
		achieved_at: instant.nullish(),
		/** When the goal was written (ISO 8601): a target without a window counts from that day */
		created_at: instant.nullish(),
		target: goalTarget.nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		const target = value.target;
		const missing = (key: string, kind: string) =>
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ["target", key],
				message: `obligatoire avec ${kind}`,
			});
		if (
			target?.kind === "indicator" &&
			target.aggregate === "matching_days" &&
			!target.count_min
		) {
			missing("count_min", "matching_days");
		}
		if (target?.kind === "sessions") {
			if (target.measure === "adherence" && !target.threshold) {
				missing("threshold", "adherence");
			} else if (target.measure !== "adherence" && !target.count_min) {
				missing("count_min", target.measure);
			}
		}
	});

export type ImportGoal = z.infer<typeof goalSchema>;

const planSchema = z
	.object({
		name: text(60),
		note: optionalText(4000),
		/** true: the plan followed. Applied only to an account that follows none */
		active: z.boolean().nullish(),
		/** true: a new plan is created archived. An existing plan is never changed */
		archived: z.boolean().nullish(),
		goals: z.array(goalSchema).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		const seen = new Set<string>();
		(value.goals ?? []).forEach((goal, i) => {
			const key = nameKey(goal.title);
			if (seen.has(key)) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					path: ["goals", i, "title"],
					message: `L’objectif « ${goal.title.trim()} » apparaît deux fois`,
				});
			}
			seen.add(key);
		});
	});

export type ImportPlanItem = z.infer<typeof planSchema>;

// The file ---------------------------------------------------------------------------------------

const documentSchema = z
	.object({
		format: z.enum([PATHWAY_FORMAT, EXPORT_FORMAT]),
		version: z
			.number()
			.refine((value) => (VERSIONS as readonly number[]).includes(value), {
				message: `doit valoir ${VERSIONS.slice(0, -1).join(", ")} ou ${VERSIONS[VERSIONS.length - 1]}`,
			}),
		description: z.string().nullish(),
		exported_at: z.string().nullish(),
		indicators: z.array(indicatorSchema).nullish(),
		movements: z.array(movementSchema).nullish(),
		programs: z.array(programSchema).nullish(),
		pathways: z.array(pathwaySchema).nullish(),
		journal: z.array(journalDaySchema).nullish(),
		movement_settings: z.array(movementSettingSchema).nullish(),
		sessions: z.array(sessionSchema).nullish(),
		plans: z.array(planSchema).nullish(),
		places: z.array(placeSchema).nullish(),
	})
	.strict()
	.superRefine((value, ctx) => {
		uniqueNames(
			value.indicators,
			(i) => i.name,
			ctx,
			["indicators"],
			"L’indicateur",
		);
		uniqueNames(
			value.movements,
			(m) => m.name,
			ctx,
			["movements"],
			"Le mouvement",
		);
		uniqueNames(
			value.programs,
			(p) => p.name,
			ctx,
			["programs"],
			"Le programme",
		);
		uniqueNames(
			value.pathways,
			(p) => p.name,
			ctx,
			["pathways"],
			"Le parcours",
		);
		uniqueNames(value.plans, (p) => p.name, ctx, ["plans"], "Le plan");
		uniqueNames(value.places, (p) => p.name, ctx, ["places"], "Le lieu");
	});

export type ImportDocument = z.infer<typeof documentSchema>;

// French messages ---------------------------------------------------------------------------------

const TYPE_NAMES: Record<string, string> = {
	string: "un texte",
	number: "un nombre",
	integer: "un nombre entier",
	float: "un nombre à virgule",
	boolean: "true ou false",
	object: "un objet { … }",
	array: "une liste [ … ]",
	null: "null",
	undefined: "rien",
};

const typeName = (type: string) => TYPE_NAMES[type] ?? type;
const list = (values: unknown[]) => values.map((v) => String(v)).join(", ");

const frenchErrors: z.ZodErrorMap = (issue, ctx) => {
	switch (issue.code) {
		case z.ZodIssueCode.invalid_type:
			if (issue.received === "undefined")
				return { message: "valeur obligatoire" };
			return {
				message: `${typeName(issue.expected)} attendu, reçu ${typeName(issue.received)}`,
			};
		case z.ZodIssueCode.invalid_literal:
			return { message: `doit valoir ${JSON.stringify(issue.expected)}` };
		case z.ZodIssueCode.unrecognized_keys:
			return {
				message: `${issue.keys.length > 1 ? "clés inconnues" : "clé inconnue"} : ${issue.keys.map((k) => `« ${k} »`).join(", ")}`,
			};
		case z.ZodIssueCode.invalid_union_discriminator:
			return { message: `« kind » doit valoir ${list(issue.options)}` };
		case z.ZodIssueCode.invalid_enum_value:
			return {
				message: `valeur « ${issue.received} » inconnue ; valeurs permises : ${list(issue.options)}`,
			};
		case z.ZodIssueCode.too_small:
			if (issue.type === "string") {
				return {
					message:
						issue.minimum === 1
							? "ne peut pas être vide"
							: `${issue.minimum} caractères au moins`,
				};
			}
			if (issue.type === "array") {
				return {
					message: `${issue.minimum} élément${Number(issue.minimum) > 1 ? "s" : ""} au moins`,
				};
			}
			return {
				message: `doit être ${issue.inclusive ? "supérieur ou égal à" : "supérieur à"} ${issue.minimum}`,
			};
		case z.ZodIssueCode.too_big:
			if (issue.type === "string") {
				return { message: `${issue.maximum} caractères au plus` };
			}
			if (issue.type === "array") {
				return { message: `${issue.maximum} éléments au plus` };
			}
			return {
				message: `doit être ${issue.inclusive ? "inférieur ou égal à" : "inférieur à"} ${issue.maximum}`,
			};
		case z.ZodIssueCode.custom:
			return { message: issue.message ?? ctx.defaultError };
		default:
			return { message: ctx.defaultError };
	}
};

/** "pathways[0].stages[2].criteria[1]" */
export function formatPath(path: (string | number)[]): string {
	return path
		.map((part, i) =>
			typeof part === "number" ? `[${part}]` : i === 0 ? part : `.${part}`,
		)
		.join("");
}

/** "pathways[0].stages[2] : message", or the message alone for the whole file */
export function errorText(error: ImportError): string {
	return error.path ? `${error.path} : ${error.message}` : error.message;
}

export type ParseResult =
	| { ok: true; document: ImportDocument }
	| { ok: false; errors: ImportError[] };

/** Reads a file's text (JSON) and checks its shape */
export function parseImport(raw: string): ParseResult {
	const text = raw.replace(/^﻿/, "");
	if (text.trim() === "") {
		return {
			ok: false,
			errors: [{ path: "", message: "Le fichier est vide." }],
		};
	}
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (error) {
		return {
			ok: false,
			errors: [
				{
					path: "",
					message: `Le texte n’est pas un JSON valide (${(error as Error).message}).`,
				},
			],
		};
	}
	return checkImport(data);
}

/** Checks the shape of an already parsed file */
export function checkImport(data: unknown): ParseResult {
	const result = documentSchema.safeParse(data, { errorMap: frenchErrors });
	if (result.success) return { ok: true, document: result.data };
	return {
		ok: false,
		errors: result.error.issues.map((issue) => ({
			path: formatPath(issue.path),
			message: issue.message,
		})),
	};
}
