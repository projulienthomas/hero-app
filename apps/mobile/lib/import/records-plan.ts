// What the import of a complete export (lib/journal/export.ts) writes beyond the definitions planned
// by lib/pathway/import-plan.ts: the journal's values, the settings of library movements, and the
// sessions with their exercises and sets. Every rule makes a second import of the same file a no-op:
// a value already noted the same way, a setting already there, a session already in the account (by
// its exact time, or by its day for a file of version 1) is left out. A session cut short by a failed
// run gets the exercises it misses. Pure, unit-tested with `npm test`.
import {
	mergeEntries,
	type ConflictPolicy,
	type EntryMerge,
} from "../journal/csv-import.ts";
import { dayKeyOf, mondayOf } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import { normalizeValue, type Entry } from "../journal/values.ts";
import type {
	ImportJournalDay,
	ImportMovementSetting,
	ImportSession,
} from "../pathway/import.ts";

const key = (name: string) => name.trim().toLowerCase();
const blankToNull = (value: string | null | undefined) =>
	value?.trim() ? value.trim() : null;
const count = (n: number, singular: string, plural = `${singular}s`) =>
	`${n} ${n > 1 ? plural : singular}`;

// Journal -------------------------------------------------------------------------------------------

/** What a value is checked against: the account's indicator, or the one the import creates */
export type JournalIndicator = Pick<
	Indicator,
	| "id"
	| "name"
	| "kind"
	| "min_value"
	| "max_value"
	| "choices"
	| "cadence"
	| "multiple"
>;

/** A value of the file not written, with why (the wording of the CSV import) */
export type JournalRejection = {
	date: string;
	indicator: string;
	value: string;
	reason: string;
};

export type JournalPlan = EntryMerge & {
	/** Values noted differently in the account, whatever the choice: whether to ask it */
	conflicts: number;
	rejected: JournalRejection[];
};

/**
 * The journal of the file as entries, checked as a value typed in the app (bounds, a whole note, a
 * known choice, a day not to come), a weekly value on its Monday, then merged with what is noted.
 * An indicator name that points nowhere is an error of the file.
 */
export function planJournal(input: {
	days: ImportJournalDay[];
	indicator: (name: string) => JournalIndicator | null;
	entries: Entry[];
	policy: ConflictPolicy;
	today: string;
	fail: (path: string, message: string) => null;
}): JournalPlan {
	const planned = new Map<string, Entry>();
	const rejected: JournalRejection[] = [];
	input.days.forEach((day, d) => {
		for (const [name, raw] of Object.entries(day.values)) {
			const indicator = input.indicator(name);
			if (!indicator) {
				input.fail(
					`journal[${d}].values.${name}`,
					`indicateur inconnu « ${name.trim()} » : ni dans ce fichier, ni dans ton journal`,
				);
				continue;
			}
			const reject = (reason: string) =>
				rejected.push({
					date: day.date,
					indicator: indicator.name,
					value: Array.isArray(raw) ? raw.join(", ") : String(raw),
					reason,
				});
			if (day.date > input.today) {
				reject("Jour à venir : rien n’est importé pour ce jour.");
				continue;
			}
			const result = normalizeValue(indicator, raw);
			if (!result.ok) {
				reject(result.message);
				continue;
			}
			if (!result.value) continue;
			const entry: Entry = {
				indicator_id: indicator.id,
				entry_date:
					indicator.cadence === "weekly" ? mondayOf(day.date) : day.date,
				...result.value,
			};
			const at = `${entry.indicator_id}|${entry.entry_date}`;
			const earlier = planned.get(at);
			if (earlier) {
				if (
					earlier.value_number !== entry.value_number ||
					earlier.value_text !== entry.value_text ||
					(earlier.value_choices ?? []).join("\n") !==
						(entry.value_choices ?? []).join("\n")
				) {
					reject(
						indicator.cadence === "weekly"
							? "Une autre valeur est déjà lue pour cette semaine."
							: "Une autre valeur est déjà lue pour ce jour.",
					);
				}
				continue;
			}
			planned.set(at, entry);
		}
	});
	const values = [...planned.values()];
	const keep = mergeEntries(values, input.entries, "keep");
	const merge =
		input.policy === "keep"
			? keep
			: mergeEntries(values, input.entries, input.policy);
	return { ...merge, conflicts: keep.kept, rejected };
}

// Settings of library movements ---------------------------------------------------------------------

export type ExistingMovementSetting = {
	movement_id: string;
	unilateral: boolean | null;
	increment_kg: number | null;
	load_type: "external" | "bodyweight_plus" | "assisted" | "none" | null;
};

export type MovementSettingInsert = {
	user_id: string;
	movement_id: string;
	unilateral: boolean | null;
	increment_kg: number | null;
	load_type: "external" | "bodyweight_plus" | "assisted" | "none" | null;
};

/**
 * A setting of the file for a library movement (found by name or alias) the account has no setting
 * for. One the account already has is kept; one for a movement the library no longer has is left
 * out. Both said in a warning.
 */
export function planMovementSettings(input: {
	settings: ImportMovementSetting[];
	userId: string;
	library: (name: string) => string | null;
	existing: ExistingMovementSetting[];
}) {
	const rows: MovementSettingInsert[] = [];
	const warnings: string[] = [];
	const unknown: string[] = [];
	const differing: string[] = [];
	let existing = 0;
	const taken = new Map(input.existing.map((row) => [row.movement_id, row]));
	for (const setting of input.settings) {
		const movementId = input.library(setting.movement);
		if (!movementId) {
			unknown.push(setting.movement.trim());
			continue;
		}
		const row: MovementSettingInsert = {
			user_id: input.userId,
			movement_id: movementId,
			unilateral: setting.unilateral ?? null,
			increment_kg: setting.increment_kg ?? null,
			load_type: setting.load_type ?? null,
		};
		const saved = taken.get(movementId);
		if (saved) {
			existing += 1;
			if (
				saved.unilateral !== row.unilateral ||
				Number(saved.increment_kg ?? 0) !== Number(row.increment_kg ?? 0) ||
				saved.load_type !== row.load_type
			) {
				differing.push(setting.movement.trim());
			}
			continue;
		}
		taken.set(movementId, row);
		rows.push(row);
	}
	const list = (names: string[]) => names.map((n) => `« ${n} »`).join(", ");
	if (unknown.length > 0) {
		warnings.push(
			`Réglages de mouvements non repris, ${unknown.length > 1 ? "ces mouvements ne sont" : "ce mouvement n’est"} pas dans la bibliothèque : ${list(unknown)}.`,
		);
	}
	if (differing.length > 0) {
		warnings.push(
			`Réglages de mouvements déjà présents dans ton compte, gardés tels quels : ${list(differing)}.`,
		);
	}
	return { rows, existing, warnings };
}

// Sessions ------------------------------------------------------------------------------------------

/** A session of the account, with its exercises in the order they were logged */
export type ExistingSession = {
	id: string;
	date_session: string;
	label: string | null;
	program_day_id: string | null;
	logged_exercises: { movement_id: string; created_at: string }[];
};

export type SessionInsert = {
	id: string;
	owner_id: string;
	program_day_id: string | null;
	label: string | null;
	date_session: string;
	started_at: string | null;
	ended_at: string | null;
	body_weight: number;
	is_done: boolean;
	comment: string | null;
	/** Only when the file names a place the account has or the import creates (ADR-0013) */
	place_id?: string;
};

// A feel as the file has it, without the keys it leaves empty
const withoutNulls = (value: Record<string, unknown>) =>
	Object.fromEntries(
		Object.entries(value).filter(([, v]) => v !== null && v !== undefined),
	);

/** A set as save_exercise takes it */
export type SetPayload = {
	weight: number;
	reps: number;
	kind: "warmup" | "working" | "drop" | "cheat" | "switch" | "mini";
	side: "left" | "right" | null;
	completed_at: string | null;
	duration_seconds: number | null;
	target_weight: number | null;
	target_rep_min: number | null;
	target_rep_max: number | null;
	target_reason: "increase" | "repeat" | "derived" | "calibration" | null;
	/** Only when the file has them */
	hold_seconds?: number;
	distance_m?: number;
	effort?: number;
};

/** One call of save_exercise, with the id the app chose (a call repeated writes nothing twice) */
export type ExerciseWrite = {
	id: string;
	session_id: string;
	movement_id: string;
	comment: string | null;
	/** Only when the file has them */
	effort?: number;
	feel?: Record<string, unknown>;
	sets: SetPayload[];
};

/** A session to create (row), or one the account has that misses exercises (row null) */
export type SessionWrite = {
	row: SessionInsert | null;
	exercises: ExerciseWrite[];
};

export type SessionsPlan = {
	writes: SessionWrite[];
	created: number;
	/** Sessions already in the account, left as they are */
	existing: number;
	/** Sessions of the account that get the exercises they miss (an import cut short) */
	completed: number;
	/** Exercises written, in new or completed sessions */
	exercises: number;
	warnings: string[];
};

/** Noon of a local day: the time of a session of a file that only gives its day */
export function localNoon(day: string): string {
	const [year, month, date] = day.split("-").map(Number);
	return new Date(year, month - 1, date, 12).toISOString();
}

const time = (value: string) => new Date(value).getTime();

/**
 * The sessions of the file against the account's. A session is the same when it has the same exact
 * time (`date_time`, version 2), or, for a file without it, the same local day, label and program
 * day, each session of the account matched once. A session found is left as it is, unless it has
 * fewer exercises than the file and those it has are the file's first ones: it then gets the others.
 * A session's program day is the account's day of the same program and day names; without one the
 * session keeps its label and is linked to no day.
 */
export function planSessions(input: {
	sessions: ImportSession[];
	existing: ExistingSession[];
	userId: string;
	newId: () => string;
	movementId: (name: string, path: string) => string | null;
	programDay: (program: string, day: string) => string | null;
	/** The place of that name (ADR-0013); missing: sessions keep no place */
	place?: (name: string) => string | null;
}): SessionsPlan {
	const plan: SessionsPlan = {
		writes: [],
		created: 0,
		existing: 0,
		completed: 0,
		exercises: 0,
		warnings: [],
	};
	const used = new Set<string>();
	const byTime = new Map<number, ExistingSession[]>();
	for (const session of input.existing) {
		const at = time(session.date_session);
		byTime.set(at, [...(byTime.get(at) ?? []), session]);
	}
	const unlinked = new Set<string>();
	let unlinkedCount = 0;
	let emptyExercises = 0;

	input.sessions.forEach((session, s) => {
		const path = `sessions[${s}]`;
		const label = blankToNull(session.label);
		let programDayId: string | null = null;
		if (session.program && session.program_day) {
			programDayId = input.programDay(session.program, session.program_day);
			if (!programDayId) {
				unlinked.add(
					`${session.program.trim()} · ${session.program_day.trim()}`,
				);
				unlinkedCount += 1;
			}
		}
		// Resolved before anything is planned: an unknown movement is an error of the file
		const exercises = (session.exercises ?? []).map((exercise, e) => ({
			movementId: input.movementId(
				exercise.movement,
				`${path}.exercises[${e}].movement`,
			),
			exercise,
		}));
		const match = session.date_time
			? (byTime.get(time(session.date_time)) ?? []).find(
					(row) => !used.has(row.id),
				)
			: input.existing.find(
					(row) =>
						!used.has(row.id) &&
						dayKeyOf(new Date(row.date_session)) === session.date &&
						blankToNull(row.label) === label &&
						row.program_day_id === programDayId,
				);
		if (match) used.add(match.id);

		// The exercises to write from the `from`-th; those without sets are left out and counted, for
		// the warning, only once the writes are planned (`empty`)
		let empty = 0;
		const toWrite = (from: number, sessionId: string): ExerciseWrite[] =>
			exercises.slice(from).flatMap(({ movementId, exercise }) => {
				const sets = exercise.sets ?? [];
				if (!movementId) return [];
				if (sets.length === 0) {
					empty += 1;
					return [];
				}
				return [
					{
						id: input.newId(),
						session_id: sessionId,
						movement_id: movementId,
						comment: blankToNull(exercise.comment),
						...(exercise.effort != null ? { effort: exercise.effort } : {}),
						...(exercise.feel ? { feel: withoutNulls(exercise.feel) } : {}),
						sets: sets.map((set) => ({
							weight: set.load_kg,
							reps: set.reps ?? 0,
							kind: set.type ?? "working",
							side: set.side ?? null,
							completed_at: set.completed_at ?? null,
							duration_seconds: set.duration_seconds ?? null,
							target_weight: set.target?.load_kg ?? null,
							target_rep_min: set.target?.rep_min ?? null,
							target_rep_max: set.target?.rep_max ?? null,
							target_reason: set.target?.reason ?? null,
							...(set.hold_seconds != null
								? { hold_seconds: set.hold_seconds }
								: {}),
							...(set.distance_m != null ? { distance_m: set.distance_m } : {}),
							...(set.effort != null ? { effort: set.effort } : {}),
						})),
					},
				];
			});

		if (match) {
			const logged = [...match.logged_exercises].sort((a, b) =>
				a.created_at.localeCompare(b.created_at),
			);
			const prefix = logged.every(
				(row, i) => exercises[i]?.movementId === row.movement_id,
			);
			if (logged.length < exercises.length && prefix) {
				const missing = toWrite(logged.length, match.id);
				if (missing.length > 0) {
					plan.writes.push({ row: null, exercises: missing });
					plan.completed += 1;
					plan.exercises += missing.length;
					emptyExercises += empty;
					return;
				}
			}
			plan.existing += 1;
			return;
		}

		const id = input.newId();
		const placeId = session.place ? (input.place?.(session.place) ?? null) : null;
		plan.writes.push({
			row: {
				id,
				owner_id: input.userId,
				program_day_id: programDayId,
				label,
				date_session: session.date_time
					? new Date(session.date_time).toISOString()
					: localNoon(session.date),
				started_at: session.started_at ?? null,
				ended_at: session.ended_at ?? null,
				body_weight: session.body_weight_kg ?? 0,
				is_done: session.done ?? false,
				comment: blankToNull(session.comment),
				...(placeId ? { place_id: placeId } : {}),
			},
			exercises: toWrite(0, id),
		});
		plan.created += 1;
		plan.exercises += plan.writes[plan.writes.length - 1].exercises.length;
		emptyExercises += empty;
	});

	if (unlinkedCount > 0) {
		plan.warnings.push(
			`${count(unlinkedCount, "séance")} ${unlinkedCount > 1 ? "gardent leur nom mais ne sont liées" : "garde son nom mais n’est liée"} à aucun jour de programme : ${[
				...unlinked,
			]
				.map((name) => `« ${name} »`)
				.join(", ")} n’existe pas dans ton compte.`,
		);
	}
	if (emptyExercises > 0) {
		plan.warnings.push(
			`${count(emptyExercises, "exercice")} sans série ${emptyExercises > 1 ? "ne sont" : "n’est"} pas repris.`,
		);
	}
	return plan;
}
