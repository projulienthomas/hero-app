// Logging an exercise by hand and editing a logged exercise: the forms show one row per working set (the
// left side standing for a unilateral pair, see setsToArrays). A row without reps (or seconds) is not a
// set: it is never saved, so it can never become the last performance the next targets start from. The
// edit is applied to the stored sets so that warm-ups, finisher parts, sides, targets and times survive
// the save. Pure, unit-tested with `npm test`.
import { performedSets } from "./progression/engine.ts";
import { setsToArrays, type LoggedSet } from "./queries/types.ts";

export type StoredSet = {
	set_order: number;
	kind: string;
	weight: number;
	reps: number;
	side: "left" | "right" | null;
	duration_seconds: number | null;
	hold_seconds?: number | null;
	distance_m?: number | null;
	effort?: number | null;
	completed_at?: string | null;
	target_weight?: number | null;
	target_rep_min?: number | null;
	target_rep_max?: number | null;
	target_reason?: string | null;
};

export type EditedSet = { weight: number; count: number };

/** The sets to send to save_exercise: every stored set, with the edited working values applied */
export function applyEditedSets(
	stored: StoredSet[],
	edited: EditedSet[],
	measure: "reps" | "duration",
): Omit<StoredSet, "set_order">[] {
	const toSet = (base: Omit<StoredSet, "set_order">, value: EditedSet) => ({
		...base,
		weight: value.weight,
		reps: measure === "duration" ? 0 : value.count,
		duration_seconds: measure === "duration" ? value.count : null,
	});

	const ordered = [...stored].sort((a, b) => a.set_order - b.set_order);
	const result: Omit<StoredSet, "set_order">[] = [];
	let working = -1;
	for (const { set_order: _order, ...set } of ordered) {
		if (set.kind !== "working") {
			result.push(set);
			continue;
		}
		// A right side follows its left side: both take the edited value of the set
		if (set.side !== "right") working += 1;
		const value = edited[working];
		// A working set removed in the form, or whose reps (seconds) were cleared, is dropped
		if (!value || value.count <= 0) continue;
		result.push(toSet(set, value));
	}
	// Sets added in the form; the form's empty rows are not sets
	for (let i = working + 1; i < edited.length; i++) {
		if (edited[i].count <= 0) continue;
		result.push(
			toSet(
				{
					kind: "working",
					weight: 0,
					reps: 0,
					side: null,
					duration_seconds: null,
				},
				edited[i],
			),
		);
	}
	return result;
}

/** A row of a set form as typed: reps (or seconds for a timed movement) and load in kg */
export type TypedSet = { count: string; weight: string };

/**
 * What a set can hold, for every way of typing one (the set forms and the guided session). The columns
 * are unbounded (integer reps and seconds, numeric loads, never negative: an assisted movement stores
 * its help as a positive load), so these are the app's own limits against a slip of the finger.
 */
export const SET_LIMITS = {
	reps: { min: 1, max: 200 },
	seconds: { min: 1, max: 7200 },
	load: { min: 0, max: 1000, decimals: 2 },
} as const;

/** The session's body weight, in kg */
export const BODY_WEIGHT_LIMITS = { min: 20, max: 400, decimals: 2 } as const;

/** Characters a field takes: « 7200 », « 999,75 » */
export const COUNT_MAX_LENGTH = 4;
export const LOAD_MAX_LENGTH = 7;
export const BODY_WEIGHT_MAX_LENGTH = 6;

// « 7 200 »: thousands apart by a narrow no-break space, as French writes them
const thousands = (value: number) =>
	String(value).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");

function hasMoreDecimals(value: number, decimals: number) {
	const scaled = value * 10 ** decimals;
	return Math.abs(scaled - Math.round(scaled)) > 1e-6;
}

/**
 * The problem of a count typed for a set (reps, or seconds for a timed movement), in French, as the
 * end of a sentence; null when it is one. 0 is not checked unless `required`: in a form it is an empty
 * row, not a set.
 */
export function countProblem(
	count: number,
	measure: "reps" | "duration" = "reps",
	/** A set is being logged: 0 is not one */
	required = false,
): string | null {
	if (Number.isNaN(count)) return "saisis un nombre positif, par exemple 12.";
	if (count === 0 && !required) return null;
	const { min, max } =
		measure === "duration" ? SET_LIMITS.seconds : SET_LIMITS.reps;
	const unit = measure === "duration" ? "secondes" : "reps";
	if (!Number.isInteger(count))
		return `un nombre entier de ${unit}, par exemple 12.`;
	if (count < min || count > max)
		return `entre ${min} et ${thousands(max)} ${unit}.`;
	return null;
}

/** The problem of a load typed for a set, in French, as the end of a sentence; null when it is one */
export function loadProblem(load: number): string | null {
	const { min, max, decimals } = SET_LIMITS.load;
	if (Number.isNaN(load))
		return "saisis un nombre positif, par exemple 12 ou 12,5.";
	if (load < min || load > max)
		return `une charge entre ${min} et ${thousands(max)} kg.`;
	if (hasMoreDecimals(load, decimals))
		return "deux décimales au plus, par exemple 12,25.";
	return null;
}

/**
 * The problem of the session's body weight as typed, in French; null when it is one or empty. A value
 * unchanged from `loaded` (what the session holds, imported or older than these limits) never blocks.
 */
export function bodyWeightProblem(
	text: string,
	loaded?: string,
): string | null {
	if (text.trim() === "" || text === loaded) return null;
	const weight = parseSetNumber(text);
	const { min, max, decimals } = BODY_WEIGHT_LIMITS;
	if (Number.isNaN(weight))
		return "Saisis ton poids en kilos, par exemple 72,5.";
	if (weight < min || weight > max)
		return `Un poids entre ${min} et ${max} kg.`;
	if (hasMoreDecimals(weight, decimals))
		return "Deux décimales au plus, par exemple 72,25.";
	return null;
}

/**
 * A number typed in a set's field: "12,5" and "12.5" are both accepted, empty is 0. Anything else
 * (letters, a negative number, two separators) is NaN.
 */
export function parseSetNumber(value: string): number {
	const text = value.trim().replace(",", ".");
	if (text === "") return 0;
	if (!/^\d*\.?\d*$/.test(text) || text === ".") return Number.NaN;
	return Number(text);
}

export type TypedSetsProblem = {
	/** The row, from 0 */
	row: number;
	field: "count" | "weight";
	/** « Série 2 : entre 1 et 200 reps. » */
	message: string;
};

/**
 * The values of a set form, row by row (a row keeps its position, so an edit maps back to the stored
 * sets): reps and seconds as whole numbers, loads as typed. `sets` is null with the first problem
 * (its row, its field and a French message) when a value cannot be read or is out of SET_LIMITS; a row
 * without reps (or seconds) is not a set and only needs readable values. `performed` counts the rows
 * that are sets (reps or seconds > 0). `loaded`: the rows as the form opened them (an edit); a value
 * unchanged from its row there is the stored one, imported or older than these limits, and is only
 * checked to be readable, so editing a comment never stumbles on it.
 */
export function readTypedSets(
	rows: TypedSet[],
	noLoad = false,
	measure: "reps" | "duration" = "reps",
	loaded: TypedSet[] = [],
):
	| { sets: EditedSet[]; performed: number; error: null; problem: null }
	| {
			sets: null;
			performed: number;
			error: string;
			problem: TypedSetsProblem;
	  } {
	const sets = rows.map((row) => ({
		count: parseSetNumber(row.count),
		weight: noLoad ? 0 : parseSetNumber(row.weight),
	}));
	const performed = sets.filter((set) => set.count > 0).length;
	for (const [row, set] of sets.entries()) {
		const isSet = set.count > 0;
		const keptCount = rows[row].count === loaded[row]?.count;
		const keptWeight = rows[row].weight === loaded[row]?.weight;
		const count =
			keptCount && !Number.isNaN(set.count)
				? null
				: countProblem(set.count, measure);
		const weight = Number.isNaN(set.weight)
			? loadProblem(set.weight)
			: isSet && !keptWeight
				? loadProblem(set.weight)
				: null;
		const field = count ? "count" : weight ? "weight" : null;
		if (field) {
			const message = `Série ${row + 1} : ${count ?? weight}`;
			return {
				sets: null,
				performed,
				error: message,
				problem: { row, field, message },
			};
		}
	}
	return { sets, performed, error: null, problem: null };
}

/**
 * The working sets of a performance that were done, in order (the left side standing for a unilateral
 * pair): the sets to beat. A set saved without reps or seconds by an older build is left out, as the
 * targets leave it out, so the n-th set shown is the one the n-th target starts from.
 */
export function lastPerformedSets(sets: LoggedSet[]): EditedSet[] {
	const { reps, weights } = setsToArrays(sets);
	return performedSets(
		reps.map((count, i) => ({ reps: count, weight: weights[i] })),
	).map((set) => ({ weight: set.weight, count: set.reps }));
}

/**
 * The working sets a session lists, in order, each with its number: both sides of a unilateral set
 * carry the same number, and a set saved without reps or seconds by an older build is left out before
 * counting, so the first set shown is « Série 1 »
 */
export function numberedWorkingSets<
	T extends Pick<
		StoredSet,
		"set_order" | "kind" | "weight" | "reps" | "side" | "duration_seconds"
	>,
>(sets: T[]): (T & { number: number })[] {
	const shown = sets
		.filter(
			(set) =>
				set.kind === "working" &&
				(set.duration_seconds ?? set.reps) > 0 &&
				set.weight >= 0,
		)
		.sort((a, b) => a.set_order - b.set_order);
	const numbered: (T & { number: number })[] = [];
	shown.forEach((set, i) => {
		const previous = numbered[i - 1]?.number ?? 0;
		const sameSet = set.side === "right" && shown[i - 1]?.side === "left";
		numbered.push({ ...set, number: sameSet ? previous : previous + 1 });
	});
	return numbered;
}
