// Import of a journal history from a CSV: one line per day, a `date` column and one column per
// indicator, as the app's own CSV (lib/journal/csv.ts) or a spreadsheet writes it. Semicolons or
// commas, a UTF-8 byte order mark, quoting as in RFC 4180, decimal commas, "oui" / "non". Each column
// is matched to an existing indicator, a new one, or ignored; then every value is checked against its
// indicator before anything is written (the database would refuse a whole batch for one bad value).
// Writing the same file twice writes nothing the second time. Pure, unit-tested with `npm test`.
import { isDayKey, mondayOf } from "./dates.ts";
import {
	draftFromIndicator,
	MAX_CHOICES,
	NAME_MAX_LENGTH,
	validateDraft,
	type Indicator,
	type IndicatorKind,
} from "./indicators.ts";
import {
	indexEntries,
	normalizeValue,
	parseNumberInput,
	type Entry,
	type ValueResult,
} from "./values.ts";

export type CsvTable = {
	header: string[];
	/** Lines after the header, empty ones left out, each with its line number in the file */
	rows: { line: number; cells: string[] }[];
	separator: ";" | "," | "\t";
};

// Splits a text into records and fields (RFC 4180): quotes around a field, "" for a quote inside,
// separators and line breaks inside quotes kept
function records(text: string, separator: string): string[][] {
	const result: string[][] = [];
	let record: string[] = [];
	let field = "";
	let quoted = false;
	for (let i = 0; i < text.length; i += 1) {
		const char = text[i];
		if (quoted) {
			if (char === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i += 1;
				} else {
					quoted = false;
				}
			} else {
				field += char;
			}
			continue;
		}
		if (char === '"' && field === "") {
			quoted = true;
		} else if (char === separator) {
			record.push(field);
			field = "";
		} else if (char === "\r" || char === "\n") {
			if (char === "\r" && text[i + 1] === "\n") i += 1;
			record.push(field);
			result.push(record);
			record = [];
			field = "";
		} else {
			field += char;
		}
	}
	if (field !== "" || record.length > 0) {
		record.push(field);
		result.push(record);
	}
	return result;
}

// The separator is the one the header line holds most of, outside quotes
function detectSeparator(text: string): CsvTable["separator"] {
	const firstLine = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, "");
	const count = (char: string) => firstLine.split(char).length - 1;
	const candidates: CsvTable["separator"][] = [";", ",", "\t"];
	return candidates.reduce((best, char) =>
		count(char) > count(best) ? char : best,
	);
}

/** The table of a CSV text: header, non-empty lines and the separator found */
export function parseCsv(text: string): CsvTable {
	const clean = text.replace(/^﻿/, "");
	const separator = detectSeparator(clean);
	const all = records(clean, separator);
	const header = (all[0] ?? []).map((cell) => cell.trim());
	const rows = all
		.slice(1)
		.map((cells, i) => ({ line: i + 2, cells }))
		.filter((row) => row.cells.some((cell) => cell.trim() !== ""));
	return { header, rows, separator };
}

/** A day written 'AAAA-MM-JJ' or 'JJ/MM/AAAA', as a day key; null otherwise */
export function parseDay(text: string): string | null {
	const value = text.trim();
	if (isDayKey(value)) return value;
	const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
	if (!french) return null;
	const key = `${french[3]}-${french[2].padStart(2, "0")}-${french[1].padStart(2, "0")}`;
	return isDayKey(key) ? key : null;
}

const cellOf = (row: { cells: string[] }, column: number) =>
	(row.cells[column] ?? "").trim();

/** The column named `date`, or else the first one whose every value is a day; null without one */
export function findDateColumn(table: CsvTable): number | null {
	const named = table.header.findIndex(
		(name) => name.trim().toLowerCase() === "date",
	);
	if (named >= 0) return named;
	for (let column = 0; column < table.header.length; column += 1) {
		const values = table.rows
			.map((row) => cellOf(row, column))
			.filter((value) => value !== "");
		if (values.length > 0 && values.every((value) => parseDay(value))) {
			return column;
		}
	}
	return null;
}

const YES = ["oui", "yes", "true", "vrai"];
const NO = ["non", "no", "false", "faux"];

/** "oui", "non" and their English or boolean forms, any case; null for anything else */
export function parseYesNo(text: string): boolean | null {
	const value = text.trim().toLowerCase();
	if (YES.includes(value)) return true;
	if (NO.includes(value)) return false;
	return null;
}

export type ColumnGuess = Pick<
	Indicator,
	"kind" | "min_value" | "max_value" | "choices" | "cadence"
>;

/**
 * The kind of indicator a column looks like, from its values (and the days they are on): only
 * oui / non gives yes / no; whole numbers from 0 to 10 a note from 0 to 10; other numbers a number;
 * 2 to 12 different texts a choice. null when nothing fits (an empty column, a free text): the column
 * is then ignored unless matched by hand. Values only ever on Mondays (4 at least) suggest a weekly
 * indicator.
 */
export function inferColumn(
	values: string[],
	days: (string | null)[] = [],
): ColumnGuess | null {
	const filled = values
		.map((value, i) => ({ value: value.trim(), day: days[i] ?? null }))
		.filter((cell) => cell.value !== "");
	if (filled.length === 0) return null;
	const weekly =
		filled.length >= 4 &&
		filled.every(
			(cell) => cell.day !== null && mondayOf(cell.day) === cell.day,
		);
	const base = {
		min_value: null,
		max_value: null,
		choices: [],
		cadence: weekly ? ("weekly" as const) : ("daily" as const),
	};
	if (filled.every((cell) => parseYesNo(cell.value) !== null)) {
		return { ...base, kind: "yes_no" };
	}
	const numbers = filled.map((cell) => parseNumberInput(cell.value));
	if (numbers.every((value) => typeof value === "number")) {
		const scale = (numbers as number[]).every(
			(value) => Number.isInteger(value) && value >= 0 && value <= 10,
		);
		return scale
			? { ...base, kind: "scale", min_value: 0, max_value: 10 }
			: { ...base, kind: "number" };
	}
	const choices: string[] = [];
	for (const cell of filled) {
		if (!choices.some((c) => c.toLowerCase() === cell.value.toLowerCase())) {
			choices.push(cell.value);
		}
	}
	if (choices.length >= 2 && choices.length <= MAX_CHOICES) {
		return { ...base, kind: "choice", choices };
	}
	return null;
}

export type ColumnChoice =
	| { action: "ignore" }
	| { action: "existing"; indicatorId: string }
	/** A new indicator, with the id the app generated for it */
	| { action: "create"; indicator: Indicator };

const sameName = (a: string, b: string) =>
	a.trim().toLowerCase() === b.trim().toLowerCase();

/** The values and their days of one column */
export function columnValues(
	table: CsvTable,
	dateColumn: number | null,
	column: number,
) {
	return {
		values: table.rows.map((row) => cellOf(row, column)),
		days: table.rows.map((row) =>
			dateColumn === null ? null : parseDay(cellOf(row, dateColumn)),
		),
	};
}

/** A new indicator for a column, with the kind guessed and the header as its name */
export function newIndicatorFor(
	id: string,
	name: string,
	guess: ColumnGuess,
	position: number,
): Indicator {
	return {
		id,
		name: name.trim().slice(0, NAME_MAX_LENGTH),
		...guess,
		unit: null,
		group_name: null,
		lower_is_better: null,
		position,
		archived_at: null,
		pinned: false,
	};
}

/**
 * The first choice for each column: the date column ignored, an indicator of the same name (any case)
 * matched, else a new indicator of the kind guessed, else ignored.
 */
export function proposeColumns(
	table: CsvTable,
	dateColumn: number | null,
	indicators: Indicator[],
	newId: () => string,
): ColumnChoice[] {
	let position = Math.max(0, ...indicators.map((i) => i.position));
	return table.header.map((name, column): ColumnChoice => {
		if (column === dateColumn || name.trim() === "")
			return { action: "ignore" };
		const existing = indicators.find((i) => sameName(i.name, name));
		if (existing) return { action: "existing", indicatorId: existing.id };
		const { values, days } = columnValues(table, dateColumn, column);
		const guess = inferColumn(values, days);
		if (!guess) return { action: "ignore" };
		position += 1;
		return {
			action: "create",
			indicator: newIndicatorFor(newId(), name, guess, position),
		};
	});
}

/** A new indicator given another kind by the user: bounds of a note, or the column's texts as choices */
export function withKind(
	indicator: Indicator,
	kind: IndicatorKind,
	values: string[],
): Indicator {
	const choices: string[] = [];
	for (const value of values.map((v) => v.trim()).filter(Boolean)) {
		if (!choices.some((c) => sameName(c, value))) choices.push(value);
	}
	return {
		...indicator,
		kind,
		min_value: kind === "scale" ? 0 : null,
		max_value: kind === "scale" ? 10 : null,
		choices: kind === "choice" ? choices : [],
	};
}

/**
 * What is wrong with a new indicator before it is created, in French, or null: its form's checks,
 * and a name already taken by an indicator or another new one.
 */
export function newIndicatorProblem(
	indicator: Indicator,
	taken: string[],
): string | null {
	const result = validateDraft(draftFromIndicator(indicator));
	if (!result.ok) return result.message;
	if (taken.some((name) => sameName(name, indicator.name))) {
		return `Un indicateur s’appelle déjà « ${indicator.name.trim()} ».`;
	}
	return null;
}

/** A cell read for an indicator, then checked as a value typed in the app */
export function csvCellValue(indicator: Indicator, text: string): ValueResult {
	const value = text.trim();
	if (value === "") return { ok: true, value: null };
	if (indicator.kind === "yes_no") {
		const parsed =
			value === "1" ? true : value === "0" ? false : parseYesNo(value);
		return parsed === null
			? { ok: false, message: "Réponds par oui ou par non." }
			: normalizeValue(indicator, parsed);
	}
	if (indicator.kind === "choice" && indicator.multiple) {
		// Several choices in one cell, separated by semicolons (as the export writes them)
		const parts = value
			.split(";")
			.map((part) => part.trim())
			.filter(Boolean);
		const picked = parts.map((part) =>
			indicator.choices.find((c) => sameName(c, part)),
		);
		return picked.every((choice) => choice !== undefined)
			? normalizeValue(indicator, picked as string[])
			: { ok: false, message: "Ce n’est pas un des choix de cet indicateur." };
	}
	if (indicator.kind === "choice") {
		// The choice as written in the indicator, whatever the case in the file
		const choice = indicator.choices.find((c) => sameName(c, value));
		return choice
			? normalizeValue(indicator, choice)
			: { ok: false, message: "Ce n’est pas un des choix de cet indicateur." };
	}
	return normalizeValue(indicator, value);
}

export type ConflictPolicy = "keep" | "replace";

export type Rejection = {
	/** Line in the file, the header being line 1 */
	line: number;
	column: string;
	value: string;
	reason: string;
};

export type CsvImportPlan = {
	/** Indicators to create first */
	created: Indicator[];
	/** Values to write (upsert on indicator and day) */
	writes: Entry[];
	/** Values already noted the same way */
	unchanged: number;
	/** Values already noted differently and kept ("Garder ce qui est déjà noté") */
	kept: number;
	/** Of the writes, values that replace another one */
	replaced: number;
	rejected: Rejection[];
	/** Days of the file read */
	days: number;
};

const sameValue = (a: Entry, b: Entry) =>
	a.value_number === b.value_number &&
	a.value_text === b.value_text &&
	(a.value_choices ?? []).join("\n") === (b.value_choices ?? []).join("\n");

/**
 * Every value of the file, checked and placed: a weekly indicator on its Monday, days in the future
 * and values that do not fit refused with their reason, values identical to what is noted skipped,
 * different ones kept or replaced as the user chose. An empty cell never clears a value.
 */
export function planCsvImport(input: {
	table: CsvTable;
	dateColumn: number;
	columns: ColumnChoice[];
	indicators: Indicator[];
	entries: Entry[];
	policy: ConflictPolicy;
	/** The user's local day: later days are refused */
	today: string;
}): CsvImportPlan {
	const created = input.columns.flatMap((choice) =>
		choice.action === "create" ? [choice.indicator] : [],
	);
	const byId = new Map(
		[...input.indicators, ...created].map((indicator) => [
			indicator.id,
			indicator,
		]),
	);
	const planned = new Map<string, { entry: Entry; line: number }>();
	const plan: CsvImportPlan = {
		created,
		writes: [],
		unchanged: 0,
		kept: 0,
		replaced: 0,
		rejected: [],
		days: 0,
	};
	const dateName = input.table.header[input.dateColumn] || "date";

	for (const row of input.table.rows) {
		const dateText = cellOf(row, input.dateColumn);
		const day = parseDay(dateText);
		const reject = (column: string, value: string, reason: string) =>
			plan.rejected.push({ line: row.line, column, value, reason });
		if (!day) {
			reject(
				dateName,
				dateText,
				"Date illisible : AAAA-MM-JJ ou JJ/MM/AAAA attendu.",
			);
			continue;
		}
		if (day > input.today) {
			reject(
				dateName,
				dateText,
				"Jour à venir : rien n’est importé pour ce jour.",
			);
			continue;
		}
		plan.days += 1;
		input.columns.forEach((choice, column) => {
			if (choice.action === "ignore") return;
			const indicator = byId.get(
				choice.action === "existing" ? choice.indicatorId : choice.indicator.id,
			);
			const text = cellOf(row, column);
			if (!indicator || text === "") return;
			const name = input.table.header[column];
			const result = csvCellValue(indicator, text);
			if (!result.ok) return reject(name, text, result.message);
			if (!result.value) return;
			const entry: Entry = {
				indicator_id: indicator.id,
				entry_date: indicator.cadence === "weekly" ? mondayOf(day) : day,
				...result.value,
			};
			const key = `${entry.indicator_id}|${entry.entry_date}`;
			const earlier = planned.get(key);
			if (earlier) {
				if (!sameValue(earlier.entry, entry)) {
					reject(
						name,
						text,
						indicator.cadence === "weekly"
							? `Une autre valeur est déjà lue pour cette semaine (ligne ${earlier.line}).`
							: `Une autre valeur est déjà lue pour ce jour (ligne ${earlier.line}).`,
					);
				}
				return;
			}
			planned.set(key, { entry, line: row.line });
		});
	}

	const merged = mergeEntries(
		[...planned.values()].map((value) => value.entry),
		input.entries,
		input.policy,
	);
	return { ...plan, ...merged };
}

export type EntryMerge = {
	/** Values to write (upsert on indicator and day), oldest first */
	writes: Entry[];
	/** Values already noted the same way */
	unchanged: number;
	/** Values already noted differently and kept ("Garder ce qui est déjà noté") */
	kept: number;
	/** Of the writes, values that replace another one ("Remplacer") */
	replaced: number;
};

/**
 * The values read from a file against those already noted, the rule of both imports (this CSV and
 * the JSON export): a new value is written, a value noted the same way skipped, a value noted
 * differently kept or replaced as the user chose. Never a deletion.
 */
export function mergeEntries(
	planned: Entry[],
	entries: Entry[],
	policy: ConflictPolicy,
): EntryMerge {
	const existing = indexEntries(entries);
	const merge: EntryMerge = { writes: [], unchanged: 0, kept: 0, replaced: 0 };
	for (const entry of planned) {
		const noted = existing.get(entry.indicator_id, entry.entry_date);
		if (!noted) {
			merge.writes.push(entry);
		} else if (sameValue(noted, entry)) {
			merge.unchanged += 1;
		} else if (policy === "keep") {
			merge.kept += 1;
		} else {
			merge.writes.push(entry);
			merge.replaced += 1;
		}
	}
	merge.writes.sort(
		(a, b) =>
			a.entry_date.localeCompare(b.entry_date) ||
			a.indicator_id.localeCompare(b.indicator_id),
	);
	return merge;
}

/** "Indicateur A" for a column matched or created; null when ignored */
export function columnTarget(
	choice: ColumnChoice,
	indicators: Indicator[],
): Indicator | null {
	if (choice.action === "create") return choice.indicator;
	if (choice.action === "existing") {
		return indicators.find((i) => i.id === choice.indicatorId) ?? null;
	}
	return null;
}
