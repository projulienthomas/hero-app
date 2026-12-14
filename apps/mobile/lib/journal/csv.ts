// The journal as a CSV a French spreadsheet opens directly: one line per day, one column per
// indicator (its name as the header), semicolons, a UTF-8 byte order mark, decimal commas, quoting as
// in RFC 4180 and CRLF line ends. Pure, unit-tested with `npm test`.
import { dayRange } from "./dates.ts";
import { exportNames } from "./export.ts";
import { byPosition, type Indicator } from "./indicators.ts";
import { choicesOf, indexEntries, type Entry } from "./values.ts";

const SEPARATOR = ";";
const LINE_END = "\r\n";
export const UTF8_BOM = "﻿";

/** One field, quoted when it holds the separator, a quote, a line break or outer spaces (RFC 4180) */
export function csvField(value: string): string {
	if (!/[;"\r\n]/.test(value) && value === value.trim()) return value;
	return `"${value.replace(/"/g, '""')}"`;
}

/** Between the choices of a multiple choice, in one cell */
export const CHOICES_SEPARATOR = " ; ";

// A value as a spreadsheet reads it: decimal comma, oui / non, the choice, or the choices joined
function csvValue(indicator: Indicator, entry: Entry | null): string {
	if (!entry) return "";
	if (indicator.kind === "choice")
		return choicesOf(entry).join(CHOICES_SEPARATOR);
	if (entry.value_number === null) return "";
	if (indicator.kind === "yes_no") {
		return entry.value_number === 1 ? "oui" : "non";
	}
	return String(entry.value_number).replace(".", ",");
}

/**
 * The CSV of the journal: every day from the first entry to the last, a day without any value as an
 * empty line so a chart keeps its gaps. Archived indicators keep their column. A weekly indicator
 * has its value on the Monday of its week.
 */
export function buildJournalCsv(
	indicators: Indicator[],
	entries: Entry[],
): string {
	const columns = [...indicators].sort(byPosition);
	const names = exportNames(columns);
	const known = new Set(columns.map((indicator) => indicator.id));
	const dates = entries
		.filter((entry) => known.has(entry.indicator_id))
		.map((entry) => entry.entry_date)
		.sort();
	const index = indexEntries(entries);

	const lines = [
		["date", ...columns.map((indicator) => names.get(indicator.id) as string)],
	];
	if (dates.length > 0) {
		for (const day of dayRange(dates[0], dates[dates.length - 1])) {
			lines.push([
				day,
				...columns.map((indicator) =>
					csvValue(indicator, index.get(indicator.id, day)),
				),
			]);
		}
	}
	return (
		UTF8_BOM +
		lines.map((line) => line.map(csvField).join(SEPARATOR)).join(LINE_END) +
		LINE_END
	);
}
