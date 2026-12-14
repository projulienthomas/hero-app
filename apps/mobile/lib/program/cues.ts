// The « Consignes » of a slot (slots.cues): the user's own instructions, split by what they are about.
// Every part is optional; the slot's note stays the fallback and is shown after them. save_slot keeps
// the known keys only, trimmed. Pure, unit-tested with `npm test`.

/** The parts of the « Consignes », in the order they are shown */
export const CUE_KEYS = [
	"setup",
	"execution",
	"feel",
	"errors",
	"stop_rule",
	"progression_note",
] as const;

export type CueKey = (typeof CUE_KEYS)[number];

export type Cues = Partial<Record<CueKey, string>>;

export const CUE_LABELS: Record<CueKey, string> = {
	setup: "Position de départ",
	execution: "Exécution",
	feel: "À sentir",
	errors: "Erreurs à éviter",
	stop_rule: "Critère d’arrêt",
	progression_note: "Progression",
};

/** The longest text of one part, as save_slot keeps it */
export const CUE_MAX_LENGTH = 4000;

/** The stored value read back: the known parts that hold text; anything else is dropped */
export function readCues(value: unknown): Cues {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		return {};
	const cues: Cues = {};
	for (const key of CUE_KEYS) {
		const text = (value as Record<string, unknown>)[key];
		if (typeof text === "string" && text.trim() !== "") cues[key] = text.trim();
	}
	return cues;
}

/** What save_slot takes from the form's texts: null when every part is empty */
export function cuesToSave(
	texts: Partial<Record<CueKey, string | null>>,
): Cues | null {
	const cues = readCues(texts);
	return Object.keys(cues).length > 0 ? cues : null;
}

export type CueSection = { key: CueKey | "note"; label: string; text: string };

/** What the « Consignes » sheet shows: each part that has text, then the note */
export function cueSections(cues: unknown, note: string | null): CueSection[] {
	const read = readCues(cues);
	const sections: CueSection[] = CUE_KEYS.filter((key) => read[key]).map(
		(key) => ({ key, label: CUE_LABELS[key], text: read[key] as string }),
	);
	if (note?.trim())
		sections.push({ key: "note", label: "Note", text: note.trim() });
	return sections;
}

/** Whether a slot has anything to show under « Consignes » */
export function hasCues(cues: unknown, note: string | null): boolean {
	return cueSections(cues, note).length > 0;
}
