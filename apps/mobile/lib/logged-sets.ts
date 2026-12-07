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
 * A number typed in a set's field: "12,5" and "12.5" are both accepted, empty is 0. Anything else
 * (letters, a negative number, two separators) is NaN.
 */
export function parseSetNumber(value: string): number {
	const text = value.trim().replace(",", ".");
	if (text === "") return 0;
	if (!/^\d*\.?\d*$/.test(text) || text === ".") return Number.NaN;
	return Number(text);
}

/**
 * The values of a set form, row by row (a row keeps its position, so an edit maps back to the stored
 * sets): reps and seconds rounded to a whole number, loads as typed. `sets` is null with a French
 * message when a value cannot be read; `performed` counts the rows that are sets (reps or seconds > 0).
 */
export function readTypedSets(
	rows: TypedSet[],
	noLoad = false,
):
	| { sets: EditedSet[]; performed: number; error: null }
	| { sets: null; performed: number; error: string } {
	const sets = rows.map((row) => ({
		count: Math.round(parseSetNumber(row.count)),
		weight: noLoad ? 0 : parseSetNumber(row.weight),
	}));
	const performed = sets.filter((set) => set.count > 0).length;
	const invalid = sets.findIndex(
		(set) => Number.isNaN(set.count) || Number.isNaN(set.weight),
	);
	if (invalid >= 0) {
		return {
			sets: null,
			performed,
			error: `Série ${invalid + 1} : saisis un nombre positif, par exemple 12 ou 12,5.`,
		};
	}
	return { sets, performed, error: null };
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
