// Personal records, by what a set measures: the heaviest load, the best set (load × reps), the most
// reps without a load, the longest hold, the longest timed set, the longest distance. Read from the
// working sets the user logged, never against a threshold written in the app: a record is only the
// user's own best. A record is new in a session when it beats every earlier session of the movement;
// the first time a movement is done sets no record. Pure, unit-tested with `npm test`.
import { addDays, dayKeyOf } from "../journal/dates.ts";
import { formatNumber } from "../journal/values.ts";
import type { DayKey } from "../pathway/model.ts";
import { distanceText, durationText } from "../program/dose-text.ts";

export type RecordKind =
	| "max_weight"
	| "best_set"
	| "max_reps"
	| "longest_hold"
	| "longest_duration"
	| "longest_distance";

/** The order records are listed in */
export const RECORD_KINDS: RecordKind[] = [
	"max_weight",
	"best_set",
	"max_reps",
	"longest_hold",
	"longest_duration",
	"longest_distance",
];

const LABELS: Record<RecordKind, string> = {
	max_weight: "Charge max",
	best_set: "Meilleure série",
	max_reps: "Plus de répétitions",
	longest_hold: "Plus longue tenue",
	longest_duration: "Plus longue durée",
	longest_distance: "Plus longue distance",
};

export const recordLabel = (kind: RecordKind) => LABELS[kind];

/** The columns of a logged set records read (a database row fits) */
export type RecordSetRow = {
	kind: string;
	reps: number;
	weight: number;
	duration_seconds: number | null;
	hold_seconds?: number | null;
	distance_m?: number | null;
};

/** The columns of a logged exercise records read, with its movement and sets */
export type RecordRow = {
	movement_id: string;
	session_id: string | null;
	created_at: string;
	sessions: { date_session: string } | null;
	movement: { name: string; measure: string; load_type: string } | null;
	logged_sets: RecordSetRow[];
};

/** One set's value for a kind of record */
type Value = {
	/** What is compared: kg, kg × reps, reps, seconds or meters */
	score: number;
	weight: number;
	reps: number;
};

export type PersonalRecord = {
	movementId: string;
	movementName: string;
	kind: RecordKind;
	score: number;
	/** "62,5 kg", "60 kg × 8", "15 rép.", "45 s", "1,5 km" */
	text: string;
	/** The local day it was set */
	day: DayKey;
};

export type NewRecord = PersonalRecord & {
	/** The best before this session, as text */
	previousText: string;
};

/** A load type whose weight is what the user lifts: not an assistance, not nothing */
const liftsLoad = (loadType: string) =>
	loadType !== "assisted" && loadType !== "none";

/** The value of a working set for each kind of record it can set */
export function setValues(
	set: RecordSetRow,
	movement: { measure: string; load_type: string },
): Partial<Record<RecordKind, Value>> {
	if (set.kind !== "working") return {};
	const values: Partial<Record<RecordKind, Value>> = {};
	const timed = movement.measure === "duration";
	const reps = set.reps;
	const weight = set.weight;
	const seconds = set.duration_seconds ?? 0;
	const done = timed ? seconds > 0 : reps > 0;
	if (!done && !(set.distance_m && set.distance_m > 0)) return values;
	if (done && weight > 0 && liftsLoad(movement.load_type)) {
		values.max_weight = { score: weight, weight, reps };
		if (!timed) values.best_set = { score: weight * reps, weight, reps };
	}
	// A distance set counts its meters, not its reps
	if (!timed && reps > 0 && weight === 0 && !set.distance_m) {
		values.max_reps = { score: reps, weight, reps };
	}
	if (set.hold_seconds && set.hold_seconds > 0 && reps > 0) {
		values.longest_hold = { score: set.hold_seconds, weight, reps };
	}
	if (timed && seconds > 0) {
		values.longest_duration = { score: seconds, weight, reps };
	}
	if (set.distance_m && set.distance_m > 0) {
		values.longest_distance = { score: set.distance_m, weight, reps };
	}
	return values;
}

/** A record's value as it reads */
export function recordText(kind: RecordKind, value: Value): string {
	switch (kind) {
		case "max_weight":
			return `${formatNumber(value.weight)} kg`;
		case "best_set":
			return `${formatNumber(value.weight)} kg × ${value.reps}`;
		case "max_reps":
			return `${value.reps} rép.`;
		case "longest_hold":
		case "longest_duration":
			return durationText(value.score);
		case "longest_distance":
			return distanceText(value.score);
	}
}

type Best = { value: Value; day: DayKey };

const dayOf = (row: RecordRow) =>
	dayKeyOf(new Date(row.sessions?.date_session ?? row.created_at));

/** The best of each kind for each movement in the rows given, keyed `movement|kind` */
function bests(rows: RecordRow[]): Map<string, Best> {
	const result = new Map<string, Best>();
	for (const row of rows) {
		if (!row.movement) continue;
		const day = dayOf(row);
		for (const set of row.logged_sets) {
			const values = setValues(set, row.movement);
			for (const kind of RECORD_KINDS) {
				const value = values[kind];
				if (!value) continue;
				const key = `${row.movement_id}|${kind}`;
				const best = result.get(key);
				// A tie keeps the first day it was reached
				if (
					!best ||
					value.score > best.value.score ||
					(value.score === best.value.score && day < best.day)
				) {
					result.set(key, { value, day });
				}
			}
		}
	}
	return result;
}

const byKindOrder = (a: PersonalRecord, b: PersonalRecord) =>
	a.movementName.localeCompare(b.movementName, "fr") ||
	RECORD_KINDS.indexOf(a.kind) - RECORD_KINDS.indexOf(b.kind);

function recordOf(
	key: string,
	best: Best,
	names: Map<string, string>,
): PersonalRecord {
	const [movementId, kind] = key.split("|") as [string, RecordKind];
	return {
		movementId,
		movementName: names.get(movementId) ?? "",
		kind,
		score: best.value.score,
		text: recordText(kind, best.value),
		day: best.day,
	};
}

const namesOf = (rows: RecordRow[]) =>
	new Map(
		rows.flatMap((row) =>
			row.movement ? [[row.movement_id, row.movement.name] as const] : [],
		),
	);

/** Every record of every movement, by movement name then kind */
export function personalRecords(rows: RecordRow[]): PersonalRecord[] {
	const names = namesOf(rows);
	return [...bests(rows)]
		.map(([key, best]) => recordOf(key, best, names))
		.sort(byKindOrder);
}

/** The records of the rows `isNew` keeps, against the best of all the others */
function beatenBy(
	rows: RecordRow[],
	isNew: (row: RecordRow) => boolean,
): NewRecord[] {
	const names = namesOf(rows);
	const before = bests(rows.filter((row) => !isNew(row)));
	const now = bests(rows.filter(isNew));
	const result: NewRecord[] = [];
	for (const [key, best] of now) {
		const previous = before.get(key);
		if (!previous || best.value.score <= previous.value.score) continue;
		const record = recordOf(key, best, names);
		result.push({
			...record,
			previousText: recordText(record.kind, previous.value),
		});
	}
	return result.sort(byKindOrder);
}

/**
 * The records a session beat: its best of a kind above the best of every other session of the
 * movement. A movement or a kind never done before sets none.
 */
export function newRecords(rows: RecordRow[], sessionId: string): NewRecord[] {
	return beatenBy(rows, (row) => row.session_id === sessionId);
}

/** The movements done better in the last `days` days, today included, than ever before them */
export function movementsImproved(
	rows: RecordRow[],
	today: DayKey,
	days: number,
): number {
	const from = addDays(today, -(days - 1));
	return new Set(
		beatenBy(rows, (row) => dayOf(row) >= from).map(
			(record) => record.movementId,
		),
	).size;
}

/** The records set in the last `days` days, today included, newest first: the home screen's widget */
export function recentRecords(
	records: PersonalRecord[],
	today: DayKey,
	days: number,
): PersonalRecord[] {
	const from = addDays(today, -(days - 1));
	return records
		.filter((record) => record.day >= from && record.day <= today)
		.sort((a, b) => b.day.localeCompare(a.day) || byKindOrder(a, b));
}

/** "Exercice B · Plus longue tenue : 45 s (avant : 40 s)" */
export function newRecordLine(record: NewRecord): string {
	return `${record.movementName} · ${recordLabel(record.kind)} : ${record.text} (avant : ${record.previousText})`;
}

/**
 * The alert at the end of a session or a routine: the trophies won and the new records, in one
 * message; null when there is nothing to celebrate
 */
export function celebration(
	trophyLines: string[],
	records: NewRecord[],
): { title: string; message: string } | null {
	if (trophyLines.length === 0 && records.length === 0) return null;
	const title =
		trophyLines.length > 0 && records.length > 0
			? "Nouveaux trophées et records 🏆"
			: trophyLines.length > 0
				? trophyLines.length > 1
					? "Nouveaux trophées 🏆"
					: "Nouveau trophée 🏆"
				: records.length > 1
					? "Nouveaux records"
					: "Nouveau record";
	return {
		title,
		message: [...trophyLines, ...records.map(newRecordLine)].join("\n"),
	};
}

/**
 * Whether the strength trophies have a place on the Progression screen: a trophy won, or a working set
 * logged on a movement that has trophies. Otherwise their section stays hidden (nothing is deleted).
 */
export function showsTrophies(
	trophies: { movement_id: string; achieved: boolean }[],
	rows: Pick<RecordRow, "movement_id" | "logged_sets">[],
): boolean {
	if (trophies.some((trophy) => trophy.achieved)) return true;
	const withTrophies = new Set(trophies.map((trophy) => trophy.movement_id));
	return rows.some(
		(row) =>
			withTrophies.has(row.movement_id) &&
			row.logged_sets.some((set) => set.kind === "working"),
	);
}
