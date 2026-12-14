// The « Effort » (0-10) and the « Ressenti » of a logged exercise (logged_exercises.effort and feel). The
// feel is one tap (RAS, gêne légère, douleur), a pain from 0 to 10 and a note, all optional; other keys
// may come from an import and are kept. With a tolerance on the slot (lib/session/tolerance.ts), two
// yes / no answers: whether the pain came back down in time (`recovered`) and whether it was stronger
// the next day (`worse_next_day`, which can be answered later by editing the exercise). The app records them and never interprets them (principle 7).
// Pure, unit-tested with `npm test`.

export type FeelLevel = "ok" | "discomfort" | "pain";

export type Feel = {
	level?: FeelLevel;
	/** 0-10 */
	pain?: number;
	note?: string;
	/** Came back down within the tolerance's minutes */
	recovered?: boolean;
	/** Stronger the next day */
	worse_next_day?: boolean;
	[key: string]: unknown;
};

export const FEEL_LEVELS: { value: FeelLevel; label: string }[] = [
	{ value: "ok", label: "RAS" },
	{ value: "discomfort", label: "Gêne légère" },
	{ value: "pain", label: "Douleur" },
];

/** The longest note of a feel, as save_exercise accepts it */
export const FEEL_NOTE_MAX_LENGTH = 500;

const isScore = (value: unknown): value is number =>
	typeof value === "number" &&
	Number.isFinite(value) &&
	value >= 0 &&
	value <= 10;

/** The stored feel read back; null when it is not an object */
export function readFeel(value: unknown): Feel | null {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		return null;
	const raw = value as Record<string, unknown>;
	const feel: Feel = { ...raw };
	if (!FEEL_LEVELS.some((l) => l.value === raw.level)) delete feel.level;
	if (!isScore(raw.pain)) delete feel.pain;
	if (typeof raw.note !== "string" || raw.note.trim() === "") delete feel.note;
	if (typeof raw.recovered !== "boolean") delete feel.recovered;
	if (typeof raw.worse_next_day !== "boolean") delete feel.worse_next_day;
	return feel;
}

/** What save_exercise takes: null when nothing was noted, the note trimmed and cut to its limit */
export function feelToSave(feel: Feel | null): Feel | null {
	if (!feel) return null;
	const read = readFeel(feel);
	if (!read) return null;
	if (read.note !== undefined)
		read.note = read.note.trim().slice(0, FEEL_NOTE_MAX_LENGTH);
	return Object.keys(read).length > 0 ? read : null;
}

/** A feel in a few words: « RAS », « Douleur 3/10 · réveil », « Gêne légère »; null when empty */
export function feelText(value: unknown): string | null {
	const feel = readFeel(value);
	if (!feel) return null;
	const parts: string[] = [];
	const level = FEEL_LEVELS.find((l) => l.value === feel.level)?.label;
	if (feel.pain !== undefined)
		parts.push(
			`${level ?? "Douleur"} ${String(feel.pain).replace(".", ",")}/10`,
		);
	else if (level) parts.push(level);
	if (feel.recovered === true) parts.push("revenue");
	if (feel.recovered === false) parts.push("pas revenue");
	if (feel.worse_next_day === true) parts.push("plus forte le lendemain");
	if (feel.worse_next_day === false) parts.push("pas plus forte le lendemain");
	if (feel.note) parts.push(feel.note);
	return parts.length > 0 ? parts.join(" · ") : null;
}

/** An effort as it reads: « effort 4/10 » */
export function effortText(effort: number | null | undefined): string | null {
	return isScore(effort)
		? `effort ${String(effort).replace(".", ",")}/10`
		: null;
}
