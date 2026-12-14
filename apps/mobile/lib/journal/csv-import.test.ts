import assert from "node:assert/strict";
import { test } from "node:test";

import { buildJournalCsv, UTF8_BOM } from "./csv.ts";
import {
	columnValues,
	csvCellValue,
	findDateColumn,
	inferColumn,
	newIndicatorFor,
	newIndicatorProblem,
	parseCsv,
	parseDay,
	planCsvImport,
	proposeColumns,
	withKind,
	type ColumnChoice,
	type ColumnGuess,
} from "./csv-import.ts";
import type { Indicator } from "./indicators.ts";
import type { Entry } from "./values.ts";

function indicator(overrides: Partial<Indicator> & { id: string }): Indicator {
	return {
		name: overrides.id,
		kind: "scale",
		min_value: 0,
		max_value: 10,
		unit: null,
		choices: [],
		group_name: null,
		cadence: "daily",
		lower_is_better: null,
		position: 1,
		archived_at: null,
		pinned: false,
		...overrides,
	};
}

const scale = indicator({ id: "a", name: "Indicateur A", position: 1 });
const amount = indicator({
	id: "b",
	name: "Indicateur B",
	kind: "number",
	min_value: 0,
	max_value: null,
	unit: "h",
	position: 2,
});
const yesNo = indicator({
	id: "c",
	name: "Indicateur C",
	kind: "yes_no",
	min_value: null,
	max_value: null,
	position: 3,
});
const choice = indicator({
	id: "d",
	name: 'Indicateur D; avec "guillemets"',
	kind: "choice",
	min_value: null,
	max_value: null,
	choices: ["Choix 1", "Choix 2"],
	position: 4,
});
const weekly = indicator({
	id: "e",
	name: "Indicateur E",
	cadence: "weekly",
	min_value: 1,
	max_value: 5,
	position: 5,
});
const ALL = [scale, amount, yesNo, choice, weekly];

const n = (id: string, date: string, value: number): Entry => ({
	indicator_id: id,
	entry_date: date,
	value_number: value,
	value_text: null,
});
const t = (id: string, date: string, value: string): Entry => ({
	indicator_id: id,
	entry_date: date,
	value_number: null,
	value_text: value,
});

const ENTRIES: Entry[] = [
	n("a", "2026-03-02", 4),
	n("b", "2026-03-02", 7.5),
	n("c", "2026-03-02", 1),
	t("d", "2026-03-02", "Choix 2"),
	n("e", "2026-03-02", 3),
	n("a", "2026-03-04", 0),
	n("c", "2026-03-04", 0),
	n("b", "2026-03-09", 1234.25),
	n("e", "2026-03-09", 5),
];

const sortEntries = (entries: Entry[]) =>
	[...entries].sort(
		(a, b) =>
			a.entry_date.localeCompare(b.entry_date) ||
			a.indicator_id.localeCompare(b.indicator_id),
	);

function ids() {
	let count = 0;
	return () => `new-${(count += 1)}`;
}

test("a CSV with a byte order mark, semicolons, quotes and CRLF", () => {
	const table = parseCsv(
		`${UTF8_BOM}date;"Note; avec ""point-virgule""";Texte\r\n2026-03-02;"7,5";"deux\r\nlignes"\r\n\r\n;;\r\n2026-03-03;8;\r\n`,
	);
	assert.equal(table.separator, ";");
	assert.deepEqual(table.header, [
		"date",
		'Note; avec "point-virgule"',
		"Texte",
	]);
	assert.deepEqual(table.rows, [
		{ line: 2, cells: ["2026-03-02", "7,5", "deux\r\nlignes"] },
		{ line: 5, cells: ["2026-03-03", "8", ""] },
	]);
});

test("commas and tabs are found on the header line", () => {
	assert.equal(parseCsv("date,A,B\n2026-03-02,1,2\n").separator, ",");
	assert.equal(parseCsv("date\tA\n2026-03-02\t1").separator, "\t");
	assert.deepEqual(parseCsv("date\tA\n2026-03-02\t1").rows, [
		{ line: 2, cells: ["2026-03-02", "1"] },
	]);
});

test("a day reads as AAAA-MM-JJ or JJ/MM/AAAA, and must exist", () => {
	assert.equal(parseDay("2026-03-02"), "2026-03-02");
	assert.equal(parseDay(" 2/3/2026 "), "2026-03-02");
	assert.equal(parseDay("31/02/2026"), null);
	assert.equal(parseDay("2026-02-30"), null);
	assert.equal(parseDay("hier"), null);
});

test("the date column is the one named date, or else the first made of days", () => {
	assert.equal(findDateColumn(parseCsv("A;Date\n1;2026-03-02")), 1);
	assert.equal(
		findDateColumn(parseCsv("A;Jour\n1;02/03/2026\n2;03/03/2026")),
		1,
	);
	assert.equal(findDateColumn(parseCsv("A;B\n1;x")), null);
});

test("a column's kind is guessed from its values", () => {
	assert.equal(inferColumn(["oui", "Non", "", "OUI"])?.kind, "yes_no");
	assert.deepEqual(inferColumn(["0", "3", "10"]), {
		kind: "scale",
		min_value: 0,
		max_value: 10,
		choices: [],
		cadence: "daily",
	});
	assert.equal(inferColumn(["7,5", "12", "-1"])?.kind, "number");
	assert.equal(inferColumn(["1", "11"])?.kind, "number");
	assert.deepEqual(inferColumn(["Choix 1", "choix 1", "Choix 2"])?.choices, [
		"Choix 1",
		"Choix 2",
	]);
	// A free text (more than 12 different values) and an empty column are not guessed
	assert.equal(
		inferColumn(Array.from({ length: 13 }, (_, i) => `Texte ${i}`)),
		null,
	);
	assert.equal(inferColumn(["", " "]), null);
	assert.equal(inferColumn(["Seul", "Seul"]), null);
	// Values only on Mondays (four at least): a weekly indicator
	assert.equal(
		inferColumn(
			["1", "2", "3", "4"],
			["2026-03-02", "2026-03-09", "2026-03-16", "2026-03-23"],
		)?.cadence,
		"weekly",
	);
	assert.equal(
		inferColumn(["1", "2", "3"], ["2026-03-02", "2026-03-09", "2026-03-16"])
			?.cadence,
		"daily",
	);
});

test("a cell is read for its indicator, then checked as a typed value", () => {
	assert.deepEqual(csvCellValue(yesNo, "Oui"), {
		ok: true,
		value: { value_number: 1, value_text: null },
	});
	assert.deepEqual(csvCellValue(yesNo, "0"), {
		ok: true,
		value: { value_number: 0, value_text: null },
	});
	assert.deepEqual(csvCellValue(choice, "choix 1"), {
		ok: true,
		value: { value_number: null, value_text: "Choix 1" },
	});
	assert.deepEqual(csvCellValue(amount, "1 234,25"), {
		ok: true,
		value: { value_number: 1234.25, value_text: null },
	});
	assert.deepEqual(csvCellValue(scale, "11"), {
		ok: false,
		message: "La valeur maximale est 10.",
	});
	assert.deepEqual(csvCellValue(scale, "2,5"), {
		ok: false,
		message: "Une note est un nombre entier.",
	});
	assert.deepEqual(csvCellValue(choice, "Choix 9"), {
		ok: false,
		message: "Ce n’est pas un des choix de cet indicateur.",
	});
	assert.deepEqual(csvCellValue(yesNo, "peut-être"), {
		ok: false,
		message: "Réponds par oui ou par non.",
	});
});

test("columns are matched by name, else created with the kind guessed, else ignored", () => {
	const table = parseCsv(
		"date;indicateur a;Nouvelle note;Nouveau choix;Texte libre;Vide\n2026-03-02;1;4;x;a;\n2026-03-03;2;5;y;b;\n2026-03-04;3;6;x;c;",
	);
	const columns = proposeColumns(table, 0, ALL, ids());
	assert.deepEqual(
		columns.map((c) => c.action),
		["ignore", "existing", "create", "create", "create", "ignore"],
	);
	assert.deepEqual(columns[1], { action: "existing", indicatorId: "a" });
	const created = columns[2].action === "create" ? columns[2].indicator : null;
	assert.deepEqual(created, {
		id: "new-1",
		name: "Nouvelle note",
		kind: "scale",
		min_value: 0,
		max_value: 10,
		choices: [],
		cadence: "daily",
		unit: null,
		group_name: null,
		lower_is_better: null,
		position: 6,
		archived_at: null,
		pinned: false,
	});
	const text = columns[4].action === "create" ? columns[4].indicator : null;
	assert.deepEqual(text?.choices, ["a", "b", "c"]);
	assert.equal(
		newIndicatorProblem(
			created as Indicator,
			ALL.map((i) => i.name),
		),
		null,
	);
	assert.equal(
		newIndicatorProblem(
			{ ...(created as Indicator), name: "INDICATEUR B" },
			ALL.map((i) => i.name),
		),
		"Un indicateur s’appelle déjà « INDICATEUR B ».",
	);
	assert.equal(
		newIndicatorProblem({ ...(created as Indicator), name: " " }, []),
		"Donne un nom à l’indicateur.",
	);
	assert.deepEqual(columnValues(table, 0, 3).values, ["x", "y", "x"]);
});

test("the app's own CSV reads back without any difference", () => {
	const table = parseCsv(buildJournalCsv(ALL, ENTRIES));
	const dateColumn = findDateColumn(table);
	assert.equal(dateColumn, 0);
	const columns = proposeColumns(table, dateColumn, ALL, ids());
	assert.deepEqual(
		columns.map((c) => (c.action === "existing" ? c.indicatorId : c.action)),
		["ignore", "a", "b", "c", "d", "e"],
	);
	const plan = planCsvImport({
		table,
		dateColumn: 0,
		columns,
		indicators: ALL,
		entries: [],
		policy: "keep",
		today: "2026-12-05",
	});
	assert.deepEqual(plan.rejected, []);
	assert.deepEqual(plan.created, []);
	assert.deepEqual(plan.writes, sortEntries(ENTRIES));
	// Every day from the first to the last, empty ones included
	assert.equal(plan.days, 8);

	// Imported again: nothing to write
	const again = planCsvImport({
		table,
		dateColumn: 0,
		columns,
		indicators: ALL,
		entries: ENTRIES,
		policy: "replace",
		today: "2026-12-05",
	});
	assert.deepEqual(again.writes, []);
	assert.equal(again.unchanged, ENTRIES.length);
});

test("into an empty journal, the app's CSV creates its indicators with their values", () => {
	const table = parseCsv(buildJournalCsv(ALL, ENTRIES));
	const columns = proposeColumns(table, 0, [], ids());
	const plan = planCsvImport({
		table,
		dateColumn: 0,
		columns,
		indicators: [],
		entries: [],
		policy: "keep",
		today: "2026-12-05",
	});
	// Indicateur D has one value in the file: not enough to tell a choice from a free text
	assert.deepEqual(
		plan.created.map((i) => [i.name, i.kind]),
		[
			["Indicateur A", "scale"],
			["Indicateur B", "number"],
			["Indicateur C", "yes_no"],
			["Indicateur E", "scale"],
		],
	);
	assert.deepEqual(plan.rejected, []);
	assert.equal(plan.writes.length, ENTRIES.length - 1);
});

test("values that do not fit are listed with their line and never written", () => {
	const table = parseCsv(
		[
			"date;Indicateur A;Indicateur C;Indicateur E",
			"2026-03-02;11;oui;3",
			"02/03/2026;4;;",
			"2026-03-03;2,5;peut-être;4",
			"2026-03-04;3;non;",
			"hier;1;;",
			"2026-12-06;1;;",
		].join("\n"),
	);
	const columns: ColumnChoice[] = [
		{ action: "ignore" },
		{ action: "existing", indicatorId: "a" },
		{ action: "existing", indicatorId: "c" },
		{ action: "existing", indicatorId: "e" },
	];
	const plan = planCsvImport({
		table,
		dateColumn: 0,
		columns,
		indicators: ALL,
		entries: [],
		policy: "keep",
		today: "2026-12-05",
	});
	assert.deepEqual(plan.rejected, [
		{
			line: 2,
			column: "Indicateur A",
			value: "11",
			reason: "La valeur maximale est 10.",
		},
		{
			line: 4,
			column: "Indicateur A",
			value: "2,5",
			reason: "Une note est un nombre entier.",
		},
		{
			line: 4,
			column: "Indicateur C",
			value: "peut-être",
			reason: "Réponds par oui ou par non.",
		},
		{
			line: 4,
			column: "Indicateur E",
			value: "4",
			reason: "Une autre valeur est déjà lue pour cette semaine (ligne 2).",
		},
		{
			line: 6,
			column: "date",
			value: "hier",
			reason: "Date illisible : AAAA-MM-JJ ou JJ/MM/AAAA attendu.",
		},
		{
			line: 7,
			column: "date",
			value: "2026-12-06",
			reason: "Jour à venir : rien n’est importé pour ce jour.",
		},
	]);
	assert.deepEqual(plan.writes, [
		n("a", "2026-03-02", 4),
		n("c", "2026-03-02", 1),
		n("e", "2026-03-02", 3),
		n("a", "2026-03-04", 3),
		n("c", "2026-03-04", 0),
	]);
});

test("what is already noted differently is kept, or replaced when asked", () => {
	const table = parseCsv(
		"date;Indicateur A\n2026-03-02;5\n2026-03-03;6\n2026-03-04;0",
	);
	const columns: ColumnChoice[] = [
		{ action: "ignore" },
		{ action: "existing", indicatorId: "a" },
	];
	const entries = [n("a", "2026-03-02", 4), n("a", "2026-03-03", 6)];
	const base = {
		table,
		dateColumn: 0,
		columns,
		indicators: ALL,
		entries,
		today: "2026-12-05",
	};
	const keep = planCsvImport({ ...base, policy: "keep" });
	assert.deepEqual(keep.writes, [n("a", "2026-03-04", 0)]);
	assert.deepEqual([keep.unchanged, keep.kept, keep.replaced], [1, 1, 0]);
	const replace = planCsvImport({ ...base, policy: "replace" });
	assert.deepEqual(replace.writes, [
		n("a", "2026-03-02", 5),
		n("a", "2026-03-04", 0),
	]);
	assert.deepEqual(
		[replace.unchanged, replace.kept, replace.replaced],
		[1, 0, 1],
	);
});

test("a new indicator given another kind takes the column's texts as choices", () => {
	const base = newIndicatorFor(
		"new-1",
		" Indicateur F ",
		inferColumn(["1", "2"]) as ColumnGuess,
		3,
	);
	assert.equal(base.name, "Indicateur F");
	const asChoice = withKind(base, "choice", ["b", "a", "B", ""]);
	assert.deepEqual(
		[asChoice.kind, asChoice.choices, asChoice.min_value],
		["choice", ["b", "a"], null],
	);
	const asNumber = withKind(asChoice, "number", []);
	assert.deepEqual(
		[asNumber.kind, asNumber.choices, asNumber.max_value],
		["number", [], null],
	);
	assert.deepEqual(
		[
			withKind(asNumber, "scale", []).min_value,
			withKind(asNumber, "scale", []).max_value,
		],
		[0, 10],
	);
});

test("a cell of a multiple choice holds its choices separated by semicolons, as the export writes them", () => {
	const several = indicator({
		id: "several",
		kind: "choice",
		min_value: null,
		max_value: null,
		choices: ["Choix 1", "Choix 2", "Choix 3"],
		multiple: true,
	});
	assert.deepEqual(csvCellValue(several, "choix 3 ; Choix 1"), {
		ok: true,
		value: {
			value_number: null,
			value_text: null,
			value_choices: ["Choix 1", "Choix 3"],
		},
	});
	assert.equal(csvCellValue(several, "Choix 1 ; Choix 9").ok, false);
});
