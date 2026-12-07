// The file a user imports to set up their own pathways (docs/IMPORT.md): indicators, movements,
// programs with their days and slots, and pathways with their stages, criteria, groups, watch rules
// and history, every reference made by name. The complete JSON export (lib/journal/export.ts) uses
// the same keys and reads back here. This module only checks the shape of the file, with French
// messages that carry the path of what is wrong ("pathways[0].stages[2].criteria[1].window_days : …");
// what the names point to is checked when planning (import-plan.ts). Pure, unit-tested with `npm test`.
import { z } from "zod";

import { isDayKey } from "../journal/dates.ts";
import {
	draftFromIndicator,
	GROUP_MAX_LENGTH,
	NAME_MAX_LENGTH,
	UNIT_MAX_LENGTH,
	validateDraft,
} from "../journal/indicators.ts";
import { LABEL_MAX, NAME_MAX, NOTE_MAX } from "./document.ts";

/** The `format` of a file written for the import, and of the complete export */
export const PATHWAY_FORMAT = "hero-app.pathway";
export const EXPORT_FORMAT = "hero-app.export";
export const FORMAT_VERSION = 1;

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
		choices: z.array(z.string()).nullish(),
		group: optionalText(GROUP_MAX_LENGTH),
		cadence: z.enum(["daily", "weekly"]).nullish(),
		lower_is_better: z.boolean().nullish(),
		pinned: z.boolean().nullish(),
		archived: z.boolean().nullish(),
	})
	.strict();

export type ImportIndicator = z.infer<typeof indicatorObject>;

const indicatorSchema = indicatorObject.superRefine((value, ctx) => {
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
		ctx.addIssue({ code: z.ZodIssueCode.custom, message: result.message });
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
		lower_is_better:
			value.type === "choice" ? null : (value.lower_is_better ?? null),
		pinned: value.pinned ?? false,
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

const slotSchema = z
	.object({
		movement: text(200),
		key_lift: z.boolean().nullish(),
		superset_group: integer(1, 100).nullish(),
		progression_rule: z.enum(["per_set", "all_sets", "manual"]).nullish(),
		rest_seconds: integer(0, 86400).nullish(),
		rest_per_side: z.boolean().nullish(),
		tempo: optionalText(40),
		note: optionalText(2000),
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
					})
					.strict(),
			)
			.nullish(),
		sets: z.array(setSchema).min(1).max(20).nullish(),
	})
	.strict();

export type ImportSlot = z.infer<typeof slotSchema>;

const programDaySchema = z
	.object({
		name: text(200),
		cadence: cadenceSchema.nullish(),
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
		aggregate: z.enum(["average", "sum", "min", "max", "matching_days"]),
		comparator: z.enum(["lte", "gte"]),
		threshold: z.number(),
		reference: z.enum(["value", "baseline"]).nullish(),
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
	groupSchema,
]);

const watchAction = { action: z.enum(["alert", "retreat"]) };

const watchRule = z.discriminatedUnion("kind", [
	indicatorCriterion.extend(watchAction),
	sessionsCriterion.extend(watchAction),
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

const pathwaySchema = z
	.object({
		name: text(NAME_MAX),
		note: optionalText(NOTE_MAX),
		position: integer(0, 1000).nullish(),
		archived: z.boolean().nullish(),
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

// The file ---------------------------------------------------------------------------------------

const documentSchema = z
	.object({
		format: z.enum([PATHWAY_FORMAT, EXPORT_FORMAT]),
		version: z.literal(FORMAT_VERSION),
		description: z.string().nullish(),
		exported_at: z.string().nullish(),
		indicators: z.array(indicatorSchema).nullish(),
		movements: z.array(movementSchema).nullish(),
		programs: z.array(programSchema).nullish(),
		pathways: z.array(pathwaySchema).nullish(),
		// Parts of the export the import leaves out (the journal is imported as a CSV)
		journal: z.unknown().optional(),
		sessions: z.unknown().optional(),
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
