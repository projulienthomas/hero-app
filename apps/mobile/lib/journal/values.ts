// Values of the journal: what an entry holds for each kind of indicator, how a typed or tapped value
// is checked before it is written, and how a stored value reads. Pure, unit-tested with `npm test`.
import { mondayOf } from "./dates.ts";
import type { Indicator } from "./indicators.ts";

/**
 * The value columns of an entry: a number (scale, number, yes / no as 0 or 1), a text (choice), or
 * several choices (a multiple choice, value_text null)
 */
export type EntryValue = {
	value_number: number | null;
	value_text: string | null;
	/** Missing or null except for a multiple choice indicator */
	value_choices?: string[] | null;
};

/** The columns of an entry the journal reads (a database row fits) */
export type Entry = EntryValue & {
	indicator_id: string;
	entry_date: string;
};

/** The row written for an entry: every value column, value_choices null unless several choices */
export function entryRow(entry: Entry) {
	return {
		indicator_id: entry.indicator_id,
		entry_date: entry.entry_date,
		value_number: entry.value_number,
		value_text: entry.value_text,
		value_choices: entry.value_choices ?? null,
	};
}

type ValueShape = Pick<
	Indicator,
	"kind" | "min_value" | "max_value" | "choices" | "multiple"
>;

export type ValueResult =
	| { ok: true; value: EntryValue | null }
	| { ok: false; message: string };

/** "7,5" and "7.5" are both accepted; empty is null */
export function parseNumberInput(text: string): number | null | "invalid" {
	const trimmed = text.trim().replace(/\s/g, "").replace(",", ".");
	if (trimmed === "") return null;
	if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return "invalid";
	const parsed = Number(trimmed);
	return Number.isFinite(parsed) ? parsed : "invalid";
}

/** A number as the user reads it: decimal comma, no float noise */
export function formatNumber(value: number): string {
	return String(Math.round(value * 1000) / 1000).replace(".", ",");
}

/**
 * Checks a value against its indicator and returns the columns to write. null (or an empty text)
 * clears the value: the entry is deleted.
 */
export function normalizeValue(
	indicator: ValueShape,
	raw: number | string | boolean | string[] | null,
): ValueResult {
	const fail = (message: string): ValueResult => ({ ok: false, message });
	const numberValue = (value: number): ValueResult => ({
		ok: true,
		value: { value_number: value, value_text: null },
	});
	if (raw === null || raw === "") return { ok: true, value: null };

	if (indicator.kind === "choice" && indicator.multiple) {
		// One choice alone reads as a list of one; nothing ticked clears the value
		const list = Array.isArray(raw)
			? raw
			: typeof raw === "string"
				? [raw]
				: null;
		if (!list) return fail("Coche un ou plusieurs choix.");
		if (list.some((choice) => !indicator.choices.includes(choice))) {
			return fail("Ce choix n’existe plus pour cet indicateur.");
		}
		// In the order of the indicator's choices, each once
		const picked = indicator.choices.filter((choice) => list.includes(choice));
		if (picked.length === 0) return { ok: true, value: null };
		return {
			ok: true,
			value: { value_number: null, value_text: null, value_choices: picked },
		};
	}
	if (Array.isArray(raw)) return fail("Cet indicateur prend une seule valeur.");

	if (indicator.kind === "choice") {
		if (typeof raw !== "string" || !indicator.choices.includes(raw)) {
			return fail("Ce choix n’existe plus pour cet indicateur.");
		}
		return { ok: true, value: { value_number: null, value_text: raw } };
	}

	if (indicator.kind === "yes_no") {
		if (raw === true || raw === 1) return numberValue(1);
		if (raw === false || raw === 0) return numberValue(0);
		return fail("Réponds par oui ou par non.");
	}

	const parsed = typeof raw === "string" ? parseNumberInput(raw) : raw;
	if (parsed === null) return { ok: true, value: null };
	if (typeof parsed !== "number" || !Number.isFinite(parsed)) {
		return fail("Entre un nombre.");
	}
	if (indicator.kind === "scale" && !Number.isInteger(parsed)) {
		return fail("Une note est un nombre entier.");
	}
	const min = indicator.min_value;
	const max = indicator.max_value;
	if (min !== null && parsed < min) {
		return fail(`La valeur minimale est ${formatNumber(min)}.`);
	}
	if (max !== null && parsed > max) {
		return fail(`La valeur maximale est ${formatNumber(max)}.`);
	}
	return numberValue(parsed);
}

/** The values of a scale, from its minimum to its maximum */
export function scaleSteps(
	indicator: Pick<Indicator, "min_value" | "max_value">,
): number[] {
	const min = indicator.min_value ?? 0;
	const max = indicator.max_value ?? 10;
	const steps: number[] = [];
	for (let value = min; value <= max; value += 1) steps.push(value);
	return steps;
}

/** The day an indicator is noted on for a day shown: the day itself, or its Monday when weekly */
export function entryDateFor(
	indicator: Pick<Indicator, "cadence">,
	day: string,
): string {
	return indicator.cadence === "weekly" ? mondayOf(day) : day;
}

const entryKey = (indicatorId: string, date: string) =>
	`${indicatorId}|${date}`;

/** Entries by indicator and day, to read the value of one indicator on one day */
export function indexEntries<T extends Entry>(entries: T[]) {
	const byKey = new Map<string, T>();
	for (const entry of entries) {
		byKey.set(entryKey(entry.indicator_id, entry.entry_date), entry);
	}
	return {
		get: (indicatorId: string, date: string) =>
			byKey.get(entryKey(indicatorId, date)) ?? null,
	};
}

/** The newest entry of an indicator up to `day` included; null when it has none */
export function latestEntry<T extends Entry>(
	entries: T[],
	indicatorId: string,
	day: string,
): T | null {
	let latest: T | null = null;
	for (const entry of entries) {
		if (entry.indicator_id !== indicatorId || entry.entry_date > day) continue;
		if (!latest || entry.entry_date > latest.entry_date) latest = entry;
	}
	return latest;
}

/** How many of the indicators have a value for the day shown ("3 sur 5 renseignés") */
export function journalProgress(
	indicators: Pick<Indicator, "id" | "cadence">[],
	entries: Entry[],
	day: string,
): { filled: number; total: number } {
	const index = indexEntries(entries);
	const filled = indicators.filter(
		(indicator) =>
			index.get(indicator.id, entryDateFor(indicator, day)) !== null,
	).length;
	return { filled, total: indicators.length };
}

/** The choices of a stored value: several for a multiple choice, one, or none */
export function choicesOf(value: EntryValue): string[] {
	if (value.value_choices && value.value_choices.length > 0) {
		return value.value_choices;
	}
	return value.value_text !== null ? [value.value_text] : [];
}

/** A stored value as the user reads it: "7", "7,5 h", "Oui", the choice, or "A, B" */
export function displayValue(
	indicator: Pick<Indicator, "kind" | "unit">,
	value: EntryValue,
): string {
	if (indicator.kind === "choice") return choicesOf(value).join(", ");
	if (value.value_number === null) return "";
	if (indicator.kind === "yes_no") {
		return value.value_number === 1 ? "Oui" : "Non";
	}
	const text = formatNumber(value.value_number);
	return indicator.unit ? `${text} ${indicator.unit}` : text;
}

/** A stored value for the JSON export: a number, true / false, the choice, or a list of choices */
export function exportValue(
	indicator: Pick<Indicator, "kind" | "multiple">,
	value: EntryValue,
): number | boolean | string | string[] | null {
	if (indicator.kind === "choice" && indicator.multiple) {
		return choicesOf(value);
	}
	if (indicator.kind === "choice") return value.value_text;
	if (value.value_number === null) return null;
	if (indicator.kind === "yes_no") return value.value_number === 1;
	return value.value_number;
}

/**
 * How the choices of an indicator are laid out, every box the same width: one row for 2 to 4 short
 * choices, a grid of 3 or 2 columns, or a vertical list with a tick when there are more than 6 or one
 * is long. A choice no longer offered but still stored counts too: it is shown, to be cleared.
 */
export type ChoiceLayout =
	| { kind: "row" }
	| { kind: "grid"; columns: 2 | 3 }
	| { kind: "list" };

const SHORT_CHOICE = 10;
const LONG_CHOICE = 18;
const MAX_BOXES = 6;

export function choiceLayout(choices: string[]): ChoiceLayout {
	const longest = Math.max(0, ...choices.map((choice) => choice.length));
	if (choices.length > MAX_BOXES || longest > LONG_CHOICE) {
		return { kind: "list" };
	}
	if (choices.length <= 4 && longest <= SHORT_CHOICE) return { kind: "row" };
	return { kind: "grid", columns: longest <= SHORT_CHOICE ? 3 : 2 };
}

/** The choices in rows of `columns` boxes; the last row is shorter, its boxes keep their width */
export function choiceRows<T>(choices: T[], columns: number): T[][] {
	const rows: T[][] = [];
	for (let start = 0; start < choices.length; start += columns) {
		rows.push(choices.slice(start, start + columns));
	}
	return rows;
}

/** The hint of an empty number field: its bounds when both are known ("0 à 100"), else "Saisir" */
export function numberPlaceholder(
	indicator: Pick<Indicator, "min_value" | "max_value">,
): string {
	if (indicator.min_value === null || indicator.max_value === null) {
		return "Saisir";
	}
	return `${formatNumber(indicator.min_value)} à ${formatNumber(indicator.max_value)}`;
}
