import assert from "node:assert/strict";
import { test } from "node:test";

import {
	choiceDistribution,
	compareToStart,
	compareWindows,
	seriesOf,
	trendOf,
	yesDaysByWeek,
} from "./aggregates.ts";
import { buildJournalCsv, csvField, UTF8_BOM } from "./csv.ts";
import {
	addDays,
	addMonths,
	dateOfDayKey,
	dayKeyOf,
	dayRange,
	daysBetween,
	isDayKey,
	mondayOf,
	monthOf,
	periodStart,
	weekOf,
} from "./dates.ts";
import {
	buildExport,
	exportFileName,
	exportNames,
	journalByDay,
} from "./export.ts";
import {
	activeIndicators,
	archiveChanges,
	askedIndicators,
	conditionText,
	draftFromIndicator,
	emptyDraft,
	groupIndicators,
	inWindow,
	INDICATOR_TEMPLATES,
	MAX_PINNED,
	moveInOrder,
	pinnedIndicators,
	validateDraft,
	windowText,
	type Indicator,
} from "./indicators.ts";
import {
	choiceLayout,
	choiceRows,
	choicesOf,
	displayValue,
	entryDateFor,
	entryRow,
	exportValue,
	formatNumber,
	journalProgress,
	latestEntry,
	normalizeValue,
	numberPlaceholder,
	parseNumberInput,
	scaleSteps,
	type Entry,
} from "./values.ts";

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
		position: 0,
		archived_at: null,
		pinned: false,
		...overrides,
	};
}

const note = indicator({ id: "note", name: "Note", position: 1 });
const amount = indicator({
	id: "amount",
	name: "Quantité",
	kind: "number",
	min_value: 0,
	max_value: null,
	unit: "h",
	position: 2,
});
const done = indicator({
	id: "done",
	name: "Fait",
	kind: "yes_no",
	min_value: null,
	max_value: null,
	position: 3,
});
const mood = indicator({
	id: "mood",
	name: "Humeur",
	kind: "choice",
	min_value: null,
	max_value: null,
	choices: ["bas", "moyen", "haut"],
	position: 4,
});
const weekly = indicator({
	id: "weekly",
	name: "Bilan",
	cadence: "weekly",
	position: 5,
});

const numberEntry = (id: string, date: string, value: number): Entry => ({
	indicator_id: id,
	entry_date: date,
	value_number: value,
	value_text: null,
});
const textEntry = (id: string, date: string, value: string): Entry => ({
	indicator_id: id,
	entry_date: date,
	value_number: null,
	value_text: value,
});

// Dates ---------------------------------------------------------------------------------------------

test("the day of a moment is the local calendar day, whatever the time zone", () => {
	// Built from local parts: late evening and just after midnight stay on their own day
	assert.equal(dayKeyOf(new Date(2026, 2, 9, 23, 45)), "2026-03-09");
	assert.equal(dayKeyOf(new Date(2026, 2, 10, 0, 5)), "2026-03-10");
	assert.equal(dayKeyOf(new Date(2026, 11, 31, 23, 59, 59)), "2026-12-31");
});

test("the day of a UTC moment follows the device's time zone", () => {
	// June: UTC+2 in Paris, UTC+12 in Auckland
	const expected: Record<string, [string, string, string]> = {
		UTC: ["2026-06-10", "2026-06-10", "2026-06-10"],
		"Europe/Paris": ["2026-06-10", "2026-06-10", "2026-06-11"],
		"Pacific/Auckland": ["2026-06-10", "2026-06-11", "2026-06-11"],
	};
	const days = expected[process.env.TZ ?? ""];
	// Another time zone (a developer's machine): the cases above do not apply
	if (!days) return;
	assert.deepEqual(
		[
			dayKeyOf(new Date("2026-06-10T11:30:00Z")),
			dayKeyOf(new Date("2026-06-10T13:30:00Z")),
			dayKeyOf(new Date("2026-06-10T23:30:00Z")),
		],
		days,
	);
});

test("a day key goes to local midnight and back", () => {
	for (const key of ["2026-01-01", "2026-03-29", "2026-09-27", "2026-12-31"]) {
		const date = dateOfDayKey(key);
		assert.equal(date.getHours(), 0);
		assert.equal(dayKeyOf(date), key);
	}
});

test("adding days crosses months, years and daylight saving changes", () => {
	assert.equal(addDays("2026-01-31", 1), "2026-02-01");
	assert.equal(addDays("2026-12-31", 1), "2027-01-01");
	assert.equal(addDays("2028-02-28", 1), "2028-02-29");
	assert.equal(addDays("2026-03-01", -1), "2026-02-28");
	// Europe: 29 March and 25 October 2026; New Zealand: 5 April and 27 September 2026
	for (const start of [
		"2026-03-28",
		"2026-10-24",
		"2026-04-04",
		"2026-09-26",
	]) {
		const next = addDays(start, 1);
		assert.equal(daysBetween(start, next), 1);
		assert.equal(addDays(next, 1), addDays(start, 2));
		assert.equal(dayRange(start, addDays(start, 2)).length, 3);
	}
	assert.equal(daysBetween("2026-03-01", "2026-04-01"), 31);
	assert.equal(daysBetween("2026-04-01", "2026-03-01"), -31);
});

test("the Monday of a week, for every day of it", () => {
	// 2 March 2026 is a Monday
	for (const day of dayRange("2026-03-02", "2026-03-08")) {
		assert.equal(mondayOf(day), "2026-03-02");
	}
	assert.equal(mondayOf("2026-03-09"), "2026-03-09");
	// A week across a year end, and across a daylight saving change
	assert.equal(mondayOf("2027-01-01"), "2026-12-28");
	assert.equal(mondayOf("2026-03-29"), "2026-03-23");
	assert.deepEqual(weekOf("2026-03-05"), {
		from: "2026-03-02",
		to: "2026-03-08",
	});
});

test("day ranges include both ends and can be empty", () => {
	assert.deepEqual(dayRange("2026-02-27", "2026-03-01"), [
		"2026-02-27",
		"2026-02-28",
		"2026-03-01",
	]);
	assert.deepEqual(dayRange("2026-03-01", "2026-03-01"), ["2026-03-01"]);
	assert.deepEqual(dayRange("2026-03-02", "2026-03-01"), []);
});

test("months have their real length and follow each other across years", () => {
	assert.deepEqual(monthOf("2026-02-14"), {
		from: "2026-02-01",
		to: "2026-02-28",
	});
	assert.deepEqual(monthOf("2028-02-01").to, "2028-02-29");
	assert.deepEqual(monthOf("2026-03-31"), {
		from: "2026-03-01",
		to: "2026-03-31",
	});
	assert.equal(addMonths("2026-12-05", 1), "2027-01-01");
	assert.equal(addMonths("2026-01-31", -1), "2025-12-01");
	assert.equal(addMonths("2026-03-29", 0), "2026-03-01");
});

test("only real days are day keys", () => {
	assert.equal(isDayKey("2026-02-28"), true);
	assert.equal(isDayKey("2026-02-30"), false);
	assert.equal(isDayKey("2026-2-3"), false);
	assert.equal(isDayKey("demain"), false);
});

test("periods start on a Monday, whole weeks back", () => {
	// Thursday 5 March 2026: this week and the five before
	assert.equal(periodStart("6w", "2026-03-05"), "2026-01-26");
	assert.equal(periodStart("3m", "2026-03-05"), "2025-12-08");
	assert.equal(periodStart("all", "2026-03-05"), null);
});

// Values --------------------------------------------------------------------------------------------

test("typed numbers accept a decimal comma", () => {
	assert.equal(parseNumberInput("7,5"), 7.5);
	assert.equal(parseNumberInput(" 7.5 "), 7.5);
	assert.equal(parseNumberInput("7,"), 7);
	assert.equal(parseNumberInput("-2"), -2);
	assert.equal(parseNumberInput(""), null);
	assert.equal(parseNumberInput("abc"), "invalid");
	assert.equal(parseNumberInput("1,2,3"), "invalid");
	assert.equal(formatNumber(7.5), "7,5");
	assert.equal(formatNumber(0.1 + 0.2), "0,3");
	assert.equal(formatNumber(8), "8");
});

test("a scale takes whole values within its bounds", () => {
	assert.deepEqual(normalizeValue(note, 7), {
		ok: true,
		value: { value_number: 7, value_text: null },
	});
	assert.equal(normalizeValue(note, 0).ok, true);
	assert.equal(normalizeValue(note, 10).ok, true);
	assert.equal(normalizeValue(note, 11).ok, false);
	assert.equal(normalizeValue(note, -1).ok, false);
	assert.equal(normalizeValue(note, 6.5).ok, false);
	assert.deepEqual(scaleSteps(note), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
	assert.deepEqual(scaleSteps({ min_value: 1, max_value: 5 }), [1, 2, 3, 4, 5]);
});

test("a number takes typed text, with its optional bounds", () => {
	assert.deepEqual(normalizeValue(amount, "7,5"), {
		ok: true,
		value: { value_number: 7.5, value_text: null },
	});
	assert.equal(normalizeValue(amount, "-1").ok, false);
	assert.equal(normalizeValue(amount, "beaucoup").ok, false);
	// No maximum: any size
	assert.equal(normalizeValue(amount, "12000").ok, true);
});

test("clearing a value is a valid result with nothing to write", () => {
	for (const target of [note, amount, done, mood]) {
		assert.deepEqual(normalizeValue(target, null), { ok: true, value: null });
	}
	assert.deepEqual(normalizeValue(amount, "  "), { ok: true, value: null });
});

test("yes / no is stored as 1 / 0, a choice as its text", () => {
	assert.deepEqual(normalizeValue(done, true), {
		ok: true,
		value: { value_number: 1, value_text: null },
	});
	assert.deepEqual(normalizeValue(done, false), {
		ok: true,
		value: { value_number: 0, value_text: null },
	});
	assert.equal(normalizeValue(done, 2).ok, false);
	assert.deepEqual(normalizeValue(mood, "moyen"), {
		ok: true,
		value: { value_number: null, value_text: "moyen" },
	});
	assert.equal(normalizeValue(mood, "ailleurs").ok, false);
	assert.equal(normalizeValue(mood, 1).ok, false);
});

test("stored values read as text", () => {
	assert.equal(displayValue(note, numberEntry("note", "2026-03-02", 7)), "7");
	assert.equal(
		displayValue(amount, numberEntry("amount", "2026-03-02", 7.5)),
		"7,5 h",
	);
	assert.equal(displayValue(done, numberEntry("done", "2026-03-02", 1)), "Oui");
	assert.equal(displayValue(done, numberEntry("done", "2026-03-02", 0)), "Non");
	assert.equal(
		displayValue(mood, textEntry("mood", "2026-03-02", "haut")),
		"haut",
	);
});

test("a weekly indicator is noted on the Monday of the week shown", () => {
	assert.equal(entryDateFor(weekly, "2026-03-05"), "2026-03-02");
	assert.equal(entryDateFor(weekly, "2026-03-02"), "2026-03-02");
	assert.equal(entryDateFor(note, "2026-03-05"), "2026-03-05");
});

test("choices are laid out in equal boxes, a grid or a list", () => {
	assert.deepEqual(choiceLayout(["Choix 1", "Choix 2", "Choix 3"]), {
		kind: "row",
	});
	assert.deepEqual(choiceLayout(["A", "B", "C", "D"]), { kind: "row" });
	// Five short choices: three columns, never a box at its natural width
	assert.deepEqual(choiceLayout(["A", "B", "C", "D", "E"]), {
		kind: "grid",
		columns: 3,
	});
	// A choice over 10 characters: two columns
	assert.deepEqual(choiceLayout(["Choix numéro 1", "Choix 2"]), {
		kind: "grid",
		columns: 2,
	});
	// More than six, or one over 18 characters: a list with a tick
	assert.deepEqual(choiceLayout(["1", "2", "3", "4", "5", "6", "7"]), {
		kind: "list",
	});
	assert.deepEqual(choiceLayout(["Un choix très très long", "B"]), {
		kind: "list",
	});
	assert.deepEqual(choiceLayout([]), { kind: "row" });
	assert.deepEqual(choiceRows(["A", "B", "C", "D", "E"], 3), [
		["A", "B", "C"],
		["D", "E"],
	]);
});

test("an empty number field shows its bounds, else asks to type", () => {
	assert.equal(numberPlaceholder({ min_value: 0, max_value: 100 }), "0 à 100");
	assert.equal(
		numberPlaceholder({ min_value: -2.5, max_value: 3 }),
		"-2,5 à 3",
	);
	assert.equal(numberPlaceholder({ min_value: 0, max_value: null }), "Saisir");
	assert.equal(
		numberPlaceholder({ min_value: null, max_value: null }),
		"Saisir",
	);
});

test("progress counts the indicators that have a value for the day", () => {
	const entries = [
		numberEntry("note", "2026-03-05", 4),
		numberEntry("note", "2026-03-04", 6),
		// The weekly value sits on Monday and counts all week
		numberEntry("weekly", "2026-03-02", 8),
	];
	assert.deepEqual(
		journalProgress([note, amount, weekly], entries, "2026-03-05"),
		{
			filled: 2,
			total: 3,
		},
	);
	assert.deepEqual(
		journalProgress([note, amount, weekly], entries, "2026-03-09"),
		{
			filled: 0,
			total: 3,
		},
	);
	assert.deepEqual(journalProgress([], entries, "2026-03-05"), {
		filled: 0,
		total: 0,
	});
});

// Indicators ----------------------------------------------------------------------------------------

test("the latest entry of an indicator, never after the day shown", () => {
	const entries = [
		numberEntry("a", "2026-03-02", 4),
		numberEntry("a", "2026-03-05", 6),
		numberEntry("b", "2026-03-06", 1),
		numberEntry("a", "2026-03-03", 5),
		numberEntry("a", "2026-03-09", 7),
	];
	assert.equal(
		latestEntry(entries, "a", "2026-03-08")?.entry_date,
		"2026-03-05",
	);
	assert.equal(latestEntry(entries, "a", "2026-03-09")?.value_number, 7);
	assert.equal(latestEntry(entries, "b", "2026-03-05"), null);
	assert.equal(latestEntry(entries, "c", "2026-03-09"), null);
});

test("the models offered are valid, neutral indicators", () => {
	assert.deepEqual(
		INDICATOR_TEMPLATES.map((template) => template.name),
		["Douleur", "Sommeil", "Stress", "Énergie"],
	);
	for (const template of INDICATOR_TEMPLATES) {
		assert.equal(validateDraft(template).ok, true);
	}
});

test("a scale needs whole bounds and a short span", () => {
	const draft = { ...emptyDraft("scale"), name: " Note " };
	const result = validateDraft(draft);
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.equal(result.values.name, "Note");
		assert.equal(result.values.min_value, 0);
		assert.equal(result.values.max_value, 10);
		assert.equal(result.values.unit, null);
		assert.deepEqual(result.values.choices, []);
	}
	assert.equal(validateDraft({ ...draft, max: "" }).ok, false);
	assert.equal(validateDraft({ ...draft, min: "5", max: "5" }).ok, false);
	assert.equal(validateDraft({ ...draft, max: "7,5" }).ok, false);
	assert.equal(validateDraft({ ...draft, max: "100" }).ok, false);
	assert.equal(validateDraft({ ...draft, max: "20" }).ok, true);
	assert.equal(validateDraft({ ...draft, name: "  " }).ok, false);
});

test("a number keeps its unit and optional bounds", () => {
	const result = validateDraft({
		...emptyDraft("number"),
		name: "Quantité",
		unit: " h ",
		min: "0",
		groupName: " Nuit ",
		lowerIsBetter: false,
	});
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.equal(result.values.unit, "h");
		assert.equal(result.values.min_value, 0);
		assert.equal(result.values.max_value, null);
		assert.equal(result.values.group_name, "Nuit");
		assert.equal(result.values.lower_is_better, false);
	}
	assert.equal(
		validateDraft({ ...emptyDraft("number"), name: "x", min: "3", max: "1" })
			.ok,
		false,
	);
	assert.equal(
		validateDraft({ ...emptyDraft("number"), name: "x", min: "abc" }).ok,
		false,
	);
});

test("a choice needs two distinct choices and has no better direction", () => {
	const draft = { ...emptyDraft("choice"), name: "Humeur" };
	assert.equal(validateDraft(draft).ok, false);
	assert.equal(validateDraft({ ...draft, choices: ["bas", " "] }).ok, false);
	assert.equal(validateDraft({ ...draft, choices: ["bas", "Bas"] }).ok, false);
	const result = validateDraft({
		...draft,
		choices: [" bas ", "", "haut"],
		lowerIsBetter: true,
	});
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.deepEqual(result.values.choices, ["bas", "haut"]);
		assert.equal(result.values.lower_is_better, null);
	}
});

test("an indicator fills its form and comes back unchanged", () => {
	for (const source of [note, amount, done, mood, weekly]) {
		const result = validateDraft(draftFromIndicator(source));
		assert.equal(result.ok, true);
		if (result.ok) {
			assert.equal(result.values.kind, source.kind);
			assert.equal(result.values.min_value, source.min_value);
			assert.equal(result.values.max_value, source.max_value);
			assert.deepEqual(result.values.choices, source.choices);
			assert.equal(result.values.cadence, source.cadence);
			assert.equal(result.values.pinned, source.pinned);
		}
	}
	const pinned = validateDraft(draftFromIndicator({ ...note, pinned: true }));
	assert.equal(pinned.ok && pinned.values.pinned, true);
});

test("two indicators at most are pinned, in their order, archived ones left out", () => {
	assert.deepEqual(
		pinnedIndicators([
			{ ...weekly, pinned: true },
			{ ...note, pinned: true, archived_at: "2026-03-01T10:00:00Z" },
			{ ...amount, pinned: true },
			{ ...done, pinned: false },
			{ ...mood, pinned: true },
		]).map((indicator) => indicator.id),
		["amount", "mood"],
	);
	assert.equal(MAX_PINNED, 2);
});

test("archiving unpins an indicator, bringing it back pins it again only while there is room", () => {
	const archived = archiveChanges({ pinned: true }, true, 0);
	assert.equal(archived.pinned, false);
	assert.notEqual(archived.archived_at, null);
	assert.deepEqual(archiveChanges({ pinned: true }, false, 1), {
		archived_at: null,
		pinned: true,
	});
	// The home screen already shows two: a third would be left out without a word
	assert.deepEqual(archiveChanges({ pinned: true }, false, MAX_PINNED), {
		archived_at: null,
		pinned: false,
	});
	assert.equal(archiveChanges({ pinned: false }, false, 0).pinned, false);
});

test("groups stand where their first indicator is, archived ones are left out", () => {
	const night = { ...amount, group_name: "Nuit", position: 1 };
	const day = { ...note, group_name: null, position: 2 };
	const night2 = { ...done, group_name: "Nuit", position: 3 };
	const gone = { ...mood, archived_at: "2026-03-01T10:00:00Z", position: 0 };
	const groups = groupIndicators(activeIndicators([night2, gone, day, night]));
	assert.deepEqual(
		groups.map((group) => [group.name, group.indicators.map((i) => i.id)]),
		[
			["Nuit", ["amount", "done"]],
			[null, ["note"]],
		],
	);
});

test("moving an indicator swaps it with its neighbour", () => {
	assert.deepEqual(moveInOrder(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
	assert.deepEqual(moveInOrder(["a", "b", "c"], "b", 1), ["a", "c", "b"]);
	assert.equal(moveInOrder(["a", "b", "c"], "a", -1), null);
	assert.equal(moveInOrder(["a", "b", "c"], "c", 1), null);
	assert.equal(moveInOrder(["a", "b", "c"], "z", 1), null);
});

// Aggregates ----------------------------------------------------------------------------------------

test("a series only holds the days that have a value", () => {
	const entries = [
		numberEntry("note", "2026-03-05", 4),
		numberEntry("note", "2026-03-02", 6),
		numberEntry("amount", "2026-03-03", 7.5),
		textEntry("mood", "2026-03-03", "bas"),
	];
	assert.deepEqual(seriesOf(entries, "note", null), [
		{ date: "2026-03-02", value: 6 },
		{ date: "2026-03-05", value: 4 },
	]);
	assert.deepEqual(seriesOf(entries, "note", "2026-03-03"), [
		{ date: "2026-03-05", value: 4 },
	]);
	assert.deepEqual(seriesOf(entries, "mood", null), []);
});

test("the last 7 days are compared to the 7 before, over the days noted", () => {
	const today = "2026-03-15";
	const points = [
		// Before both windows: ignored
		{ date: "2026-03-01", value: 100 },
		// Previous window: 2 to 8 March
		{ date: "2026-03-02", value: 6 },
		{ date: "2026-03-08", value: 8 },
		// Current window: 9 to 15 March, three days noted out of seven
		{ date: "2026-03-09", value: 4 },
		{ date: "2026-03-12", value: 5 },
		{ date: "2026-03-15", value: 3 },
	];
	const comparison = compareWindows(points, today);
	assert.equal(comparison.current, 4);
	assert.equal(comparison.previous, 7);
	assert.equal(comparison.delta, -3);
	assert.equal(comparison.currentCount, 3);
	assert.equal(comparison.previousCount, 2);
});

test("missing days are never zeros in an average", () => {
	const comparison = compareWindows(
		[{ date: "2026-03-15", value: 6 }],
		"2026-03-15",
	);
	assert.equal(comparison.current, 6);
	assert.equal(comparison.previous, null);
	assert.equal(comparison.delta, null);
	const empty = compareWindows([], "2026-03-15");
	assert.equal(empty.current, null);
	assert.equal(empty.delta, null);
});

test("a wider window compares weekly values", () => {
	const points = [
		{ date: "2026-02-02", value: 2 },
		{ date: "2026-02-09", value: 4 },
		{ date: "2026-03-02", value: 6 },
		{ date: "2026-03-09", value: 8 },
	];
	const comparison = compareWindows(points, "2026-03-15", 28);
	assert.equal(comparison.current, 7);
	assert.equal(comparison.previous, 3);
});

test("the last 7 days are compared to the first values noted", () => {
	const points = [
		// The beginning: the first 7 values noted, whatever the gaps between them
		{ date: "2026-01-05", value: 6 },
		{ date: "2026-01-09", value: 4 },
		{ date: "2026-01-20", value: 5 },
		{ date: "2026-01-21", value: 5 },
		{ date: "2026-01-22", value: 6 },
		{ date: "2026-01-25", value: 4 },
		{ date: "2026-02-01", value: 5 },
		// After the beginning: in no average
		{ date: "2026-02-15", value: 100 },
		// The last 7 days
		{ date: "2026-03-10", value: 3 },
		{ date: "2026-03-15", value: 2 },
	];
	const comparison = compareToStart(points, "2026-03-15");
	assert.equal(comparison.current, 2.5);
	assert.equal(comparison.start, 5);
	assert.equal(comparison.startFrom, "2026-01-05");
	assert.equal(comparison.startTo, "2026-02-01");
	assert.equal(comparison.delta, -2.5);
	// Everything noted this week: no beginning to compare to
	const recent = compareToStart(points.slice(-2), "2026-03-15");
	assert.equal(recent.start, null);
	assert.equal(recent.delta, null);
	assert.equal(compareToStart([], "2026-03-15").current, null);
	// A weekly indicator: 28 days against its first 4 values
	const weeklyStart = compareToStart(points, "2026-03-15", 28, 4);
	assert.equal(weeklyStart.start, 5);
	assert.equal(weeklyStart.startTo, "2026-01-21");
	assert.equal(weeklyStart.current, 2.5);
});

test("the trend is colored by the indicator's direction", () => {
	assert.deepEqual(trendOf(-1, true), { direction: "down", tone: "good" });
	assert.deepEqual(trendOf(1, true), { direction: "up", tone: "bad" });
	assert.deepEqual(trendOf(1, false), { direction: "up", tone: "good" });
	assert.deepEqual(trendOf(-1, false), { direction: "down", tone: "bad" });
	assert.deepEqual(trendOf(1, null), { direction: "up", tone: "neutral" });
	assert.deepEqual(trendOf(0.01, true), { direction: "flat", tone: "neutral" });
	assert.equal(trendOf(null, true), null);
});

test("yes days are counted per week, Monday to Sunday", () => {
	const points = [
		{ date: "2026-03-02", value: 1 },
		{ date: "2026-03-03", value: 0 },
		{ date: "2026-03-08", value: 1 },
		{ date: "2026-03-09", value: 1 },
	];
	assert.deepEqual(yesDaysByWeek(points, "2026-03-04", "2026-03-22"), [
		{ week: "2026-03-02", yes: 2, answered: 3 },
		{ week: "2026-03-09", yes: 1, answered: 1 },
		{ week: "2026-03-16", yes: 0, answered: 0 },
	]);
});

test("choices are counted in their order, removed ones last", () => {
	const entries = [
		textEntry("mood", "2026-03-02", "haut"),
		textEntry("mood", "2026-03-03", "haut"),
		textEntry("mood", "2026-03-04", "bas"),
		textEntry("mood", "2026-03-05", "ancien"),
		textEntry("mood", "2026-02-01", "moyen"),
		numberEntry("note", "2026-03-02", 3),
	];
	assert.deepEqual(choiceDistribution(entries, mood, "2026-03-01"), [
		{ choice: "bas", count: 1, share: 0.25 },
		{ choice: "moyen", count: 0, share: 0 },
		{ choice: "haut", count: 2, share: 0.5 },
		{ choice: "ancien", count: 1, share: 0.25 },
	]);
	assert.equal(
		choiceDistribution([], mood, null).every((row) => row.share === 0),
		true,
	);
});

// CSV -----------------------------------------------------------------------------------------------

test("fields are quoted as in RFC 4180", () => {
	assert.equal(csvField("simple"), "simple");
	assert.equal(csvField("a;b"), '"a;b"');
	assert.equal(csvField('dit "oui"'), '"dit ""oui"""');
	assert.equal(csvField("deux\nlignes"), '"deux\nlignes"');
	assert.equal(csvField(" bord "), '" bord "');
	assert.equal(csvField("7,5"), "7,5");
	assert.equal(csvField(""), "");
});

test("the CSV has one line per day and one column per indicator", () => {
	const tricky = { ...mood, name: 'Humeur; "ressentie"' };
	const csv = buildJournalCsv(
		[tricky, weekly, done, amount, note],
		[
			numberEntry("note", "2026-03-02", 4),
			numberEntry("amount", "2026-03-02", 7.5),
			numberEntry("weekly", "2026-03-02", 8),
			numberEntry("done", "2026-03-04", 1),
			textEntry("mood", "2026-03-04", "haut"),
			numberEntry("done", "2026-03-05", 0),
			// An entry of an indicator that no longer exists is left out
			numberEntry("deleted", "2026-01-01", 1),
		],
	);
	assert.equal(csv.startsWith(UTF8_BOM), true);
	assert.deepEqual(csv.slice(1).split("\r\n"), [
		'date;Note;Quantité;Fait;"Humeur; ""ressentie""";Bilan',
		"2026-03-02;4;7,5;;;8",
		// A day without any value keeps its line
		"2026-03-03;;;;;",
		"2026-03-04;;;oui;haut;",
		"2026-03-05;;;non;;",
		"",
	]);
});

test("an empty journal is a CSV with its header only", () => {
	assert.equal(
		buildJournalCsv([note, amount], []),
		`${UTF8_BOM}date;Note;Quantité\r\n`,
	);
	assert.equal(buildJournalCsv([], []), `${UTF8_BOM}date\r\n`);
});

// JSON export ---------------------------------------------------------------------------------------

test("indicators are exported under distinct names", () => {
	const names = exportNames([
		{ id: "a", name: "Note", position: 1 },
		{ id: "b", name: "note", position: 2 },
		{ id: "c", name: "Autre", position: 3 },
	]);
	assert.deepEqual(
		[...names],
		[
			["a", "Note"],
			["b", "note (2)"],
			["c", "Autre"],
		],
	);
});

test("the journal is exported by day, values under the indicators' names", () => {
	const journal = journalByDay(
		[mood, done, amount, note],
		[
			numberEntry("done", "2026-03-04", 1),
			numberEntry("note", "2026-03-02", 4),
			textEntry("mood", "2026-03-04", "haut"),
			numberEntry("amount", "2026-03-02", 7.5),
			numberEntry("deleted", "2026-03-02", 1),
		],
	);
	assert.deepEqual(journal, [
		{ date: "2026-03-02", values: { Note: 4, Quantité: 7.5 } },
		{ date: "2026-03-04", values: { Fait: true, Humeur: "haut" } },
	]);
	assert.deepEqual(Object.keys(journal[0].values), ["Note", "Quantité"]);
});

test("the export describes itself and carries no internal id", () => {
	const data = buildExport({
		exportedAt: new Date("2026-03-10T03:00:00Z"),
		indicators: [
			{ ...note, pinned: true },
			{ ...amount, group_name: "Nuit", lower_is_better: false },
			{ ...mood, archived_at: "2026-03-01T10:00:00Z" },
		],
		entries: [numberEntry("note", "2026-03-02", 4)],
		activeProgramId: "program-1",
		programs: [
			{
				id: "program-1",
				name: "Programme A",
				archived_at: null,
				program_days: [
					{
						id: "day-2",
						name: "Jour 2",
						position: 2,
						cadence: "per_week",
						cadence_count: 3,
						min_gap_hours: 48,
						slots: [],
					},
					{
						id: "day-1",
						name: "Jour 1",
						position: 1,
						cadence: "free",
						cadence_count: null,
						min_gap_hours: null,
						slots: [
							{
								position: 1,
								is_key_lift: true,
								superset_group: null,
								progression_rule: "per_set",
								rest_seconds: 120,
								rest_per_side: false,
								tempo: null,
								note: null,
								finisher_kind: null,
								finisher_count: null,
								finisher_load_step: null,
								finisher_rest_seconds: null,
								movement: { name: "Mouvement 1" },
								finisher_movement: null,
								alternatives: [
									{
										position: 1,
										reason: "equipment",
										movement: { name: "Mouvement 2" },
									},
								],
								set_prescriptions: [
									{
										position: 2,
										rep_min: 8,
										rep_max: 10,
										load_rule: "percent",
										load_value: 10,
										rest_seconds: null,
										label: null,
									},
									{
										position: 1,
										rep_min: 6,
										rep_max: 8,
										load_rule: "none",
										load_value: null,
										rest_seconds: null,
										label: null,
									},
								],
							},
						],
					},
				],
			},
			// Archived: exported with `archived`, so it reads back archived
			{
				id: "program-2",
				name: "Programme B",
				archived_at: "2026-03-05T10:00:00Z",
				program_days: [
					{
						id: "day-3",
						name: "Jour 1",
						position: 1,
						cadence: "free",
						cadence_count: null,
						min_gap_hours: null,
						slots: [],
					},
				],
			},
		],
		sessions: [
			{
				// 03:00 UTC: the same calendar day in UTC, Paris and Auckland
				date_session: "2026-03-10T03:00:00Z",
				started_at: "2026-03-10T02:55:00Z",
				ended_at: "2026-03-10T03:40:00Z",
				label: "Jour 1",
				body_weight: 80,
				comment: null,
				is_done: true,
				program_day: { name: "Jour 1", program: { name: "Programme A" } },
				logged_exercises: [
					{
						created_at: "2026-03-10T03:10:00Z",
						comment: "Facile",
						movement: { name: "Mouvement 1" },
						logged_sets: [
							{
								set_order: 2,
								kind: "working",
								side: null,
								weight: 60,
								reps: 8,
								duration_seconds: null,
								completed_at: "2026-03-10T03:12:00Z",
								target_weight: 60,
								target_rep_min: 6,
								target_rep_max: 8,
								target_reason: "same_load",
							},
							{
								set_order: 1,
								kind: "warmup",
								side: "left",
								weight: 0,
								reps: 0,
								duration_seconds: 30,
								completed_at: null,
								target_weight: null,
								target_rep_min: null,
								target_rep_max: null,
								target_reason: null,
							},
						],
					},
				],
			},
			{
				date_session: "2026-03-03T03:00:00Z",
				started_at: null,
				ended_at: null,
				label: null,
				body_weight: 0,
				comment: null,
				is_done: false,
				program_day: null,
				logged_exercises: [],
			},
		],
		movements: [],
		movementSettings: [
			{
				unilateral: true,
				increment_kg: null,
				load_type: null,
				movement: { name: "Mouvement 2" },
			},
			// Nothing set: not written
			{
				unilateral: null,
				increment_kg: null,
				load_type: null,
				movement: { name: "Mouvement 3" },
			},
		],
		pathways: [],
	});

	assert.equal(Object.keys(data)[0], "description");
	assert.equal(data.format, "hero-app.export");
	assert.equal(data.version, 4);
	assert.deepEqual(data.movement_settings, [
		{ movement: "Mouvement 2", unilateral: true },
	]);
	assert.deepEqual(data.movements, []);
	assert.deepEqual(data.pathways, []);
	assert.equal(typeof data.description, "string");
	assert.equal(data.exported_at, "2026-03-10T03:00:00.000Z");
	assert.deepEqual(data.indicators, [
		{
			name: "Note",
			type: "scale",
			min: 0,
			max: 10,
			cadence: "daily",
			pinned: true,
		},
		{
			name: "Quantité",
			type: "number",
			min: 0,
			unit: "h",
			group: "Nuit",
			cadence: "daily",
			lower_is_better: false,
		},
		{
			name: "Humeur",
			type: "choice",
			choices: ["bas", "moyen", "haut"],
			cadence: "daily",
			archived: true,
		},
	]);
	assert.deepEqual(data.journal, [{ date: "2026-03-02", values: { Note: 4 } }]);
	assert.deepEqual(data.programs, [
		{
			name: "Programme A",
			active: true,
			days: [
				{
					name: "Jour 1",
					slots: [
						{
							movement: "Mouvement 1",
							key_lift: true,
							progression_rule: "per_set",
							rest_seconds: 120,
							alternatives: [{ movement: "Mouvement 2", reason: "equipment" }],
							sets: [
								{ rep_min: 6, rep_max: 8 },
								{
									rep_min: 8,
									rep_max: 10,
									load_rule: "percent",
									load_value: 10,
								},
							],
						},
					],
				},
				{
					name: "Jour 2",
					cadence: { kind: "per_week", count: 3, min_gap_hours: 48 },
					slots: [],
				},
			],
		},
		{
			name: "Programme B",
			archived: true,
			days: [{ name: "Jour 1", slots: [] }],
		},
	]);
	// Oldest session first; sets in order; a timed set has seconds and no reps
	assert.deepEqual(data.sessions, [
		{
			date: "2026-03-03",
			date_time: "2026-03-03T03:00:00.000Z",
			done: false,
		},
		{
			date: "2026-03-10",
			date_time: "2026-03-10T03:00:00.000Z",
			started_at: "2026-03-10T02:55:00.000Z",
			ended_at: "2026-03-10T03:40:00.000Z",
			label: "Jour 1",
			program: "Programme A",
			program_day: "Jour 1",
			body_weight_kg: 80,
			done: true,
			exercises: [
				{
					movement: "Mouvement 1",
					comment: "Facile",
					sets: [
						{ type: "warmup", side: "left", load_kg: 0, duration_seconds: 30 },
						{
							type: "working",
							load_kg: 60,
							reps: 8,
							completed_at: "2026-03-10T03:12:00.000Z",
							target: {
								load_kg: 60,
								rep_min: 6,
								rep_max: 8,
								reason: "same_load",
							},
						},
					],
				},
			],
		},
	]);
	const text = JSON.stringify(data);
	assert.equal(text.includes("program-1"), false);
	assert.equal(text.includes("day-1"), false);
	assert.equal(text.includes('"id"'), false);
	// Round trip: the export is plain JSON
	assert.deepEqual(JSON.parse(text), data);
});

test("export files are named after their day", () => {
	assert.equal(
		exportFileName("2026-03-10", "donnees"),
		"hero-app-donnees-2026-03-10.json",
	);
	assert.equal(
		exportFileName("2026-03-10", "journal"),
		"hero-app-journal-2026-03-10.csv",
	);
});

// Indicators with a condition and multiple choices -------------------------------------------------

const after = indicator({
	id: "after",
	name: "Indicateur B",
	ask_after_program_day_id: "day-1",
});
const ifYes = indicator({
	id: "if-yes",
	name: "Indicateur C",
	ask_if_indicator_id: "done",
});
const several = indicator({
	id: "several",
	name: "Indicateur D",
	kind: "choice",
	min_value: null,
	max_value: null,
	choices: ["A", "B", "C"],
	multiple: true,
});
const session = (day: string, done: boolean, programDayId = "day-1") => ({
	programDayId,
	day,
	done,
});

test("an indicator after a program day is asked only once one of its sessions is done that day", () => {
	const day = "2026-12-07";
	const ctx = (sessions: ReturnType<typeof session>[]) => ({
		sessions,
		entries: [] as Entry[],
	});
	assert.deepEqual(askedIndicators([note, after], day, ctx([])), [note]);
	assert.deepEqual(
		askedIndicators([note, after], day, ctx([session(day, false)])),
		[note],
		"a session not finished does not ask it",
	);
	assert.deepEqual(
		askedIndicators([note, after], day, ctx([session(day, true, "day-2")])),
		[note],
		"another program day does not ask it",
	);
	assert.deepEqual(
		askedIndicators([note, after], day, ctx([session("2026-12-06", true)])),
		[note],
		"a session the day before does not ask it",
	);
	assert.deepEqual(
		askedIndicators([note, after], day, ctx([session(day, true)])),
		[note, after],
	);
	// A weekly one: a session of its week, up to the day shown
	const weeklyAfter = { ...after, cadence: "weekly" as const };
	assert.equal(
		askedIndicators([weeklyAfter], "2026-12-09", ctx([session(day, true)]))
			.length,
		1,
	);
	assert.equal(
		askedIndicators(
			[weeklyAfter],
			"2026-12-09",
			ctx([session("2026-12-10", true)]),
		).length,
		0,
	);
});

test("an indicator after a yes / no is asked only when it is « oui », never before it is answered", () => {
	const day = "2026-12-07";
	const asked = (entries: Entry[]) =>
		askedIndicators([ifYes], day, { sessions: [], entries }).length === 1;
	assert.equal(asked([]), false);
	assert.equal(asked([numberEntry("done", day, 0)]), false);
	assert.equal(asked([numberEntry("done", "2026-12-06", 1)]), false);
	assert.equal(asked([numberEntry("done", day, 1)]), true);
	// A value noted keeps it shown, so it can be read and cleared
	assert.equal(asked([numberEntry("if-yes", day, 4)]), true);
});

test("the day's progress leaves out an indicator that is not asked", () => {
	const day = "2026-12-07";
	const entries = [numberEntry("note", day, 3)];
	const asked = askedIndicators([note, after, ifYes], day, {
		sessions: [],
		entries,
	});
	assert.deepEqual(journalProgress(asked, entries, day), {
		filled: 1,
		total: 1,
	});
});

test("a condition reads in words, one at most kept by the form", () => {
	const names = {
		days: [{ id: "day-1", name: "Jour 1" }],
		indicators: [done],
	};
	assert.equal(conditionText(after, names), "après une séance de « Jour 1 »");
	assert.equal(conditionText(ifYes, names), "quand « Fait » vaut oui");
	assert.equal(conditionText(note, names), null);
	const both = validateDraft({
		...draftFromIndicator(note),
		askAfterProgramDayId: "day-1",
		askIfIndicatorId: "done",
	});
	assert.ok(both.ok);
	if (both.ok) {
		assert.equal(both.values.ask_after_program_day_id, "day-1");
		assert.equal(both.values.ask_if_indicator_id, null);
	}
	const periodic = validateDraft({
		...draftFromIndicator(ifYes),
		cadence: "periodic",
	});
	assert.ok(periodic.ok);
	if (periodic.ok) assert.equal(periodic.values.ask_if_indicator_id, null);
	const back = validateDraft(draftFromIndicator(several));
	assert.ok(back.ok && back.values.multiple);
	const single = validateDraft({ ...draftFromIndicator(note), multiple: true });
	assert.ok(
		single.ok && !single.values.multiple,
		"only a choice takes several",
	);
});

// Indicators asked during a period, or on session days ---------------------------------------------

const windowed = indicator({
	id: "windowed",
	name: "Indicateur E",
	ask_from: "2026-12-07",
	ask_until: "2026-12-13",
});
const onSessionDay = indicator({
	id: "session-day",
	name: "Indicateur F",
	ask_on_session_day: true,
});

test("an indicator with a period is asked only between its two days, both included", () => {
	const asked = (day: string, entries: Entry[] = []) =>
		askedIndicators([note, windowed], day, { sessions: [], entries }).map(
			(item) => item.id,
		);
	assert.deepEqual(asked("2026-12-06"), ["note"]);
	assert.deepEqual(asked("2026-12-07"), ["note", "windowed"]);
	assert.deepEqual(asked("2026-12-13"), ["note", "windowed"]);
	assert.deepEqual(asked("2026-12-14"), ["note"]);
	// A value noted outside the period keeps it shown, so it can be read and cleared
	assert.deepEqual(
		asked("2026-12-14", [numberEntry("windowed", "2026-12-14", 2)]),
		["note", "windowed"],
	);
	// One end only
	const from = { ...windowed, ask_until: null };
	const until = { ...windowed, ask_from: null };
	assert.equal(inWindow(from, "2027-06-01"), true);
	assert.equal(inWindow(from, "2026-12-06"), false);
	assert.equal(inWindow(until, "2026-01-01"), true);
	assert.equal(inWindow(until, "2026-12-14"), false);
	assert.equal(inWindow(note, "2026-12-14"), true);
});

test("outside its period an indicator is not missing: the day's counter leaves it out", () => {
	const day = "2026-12-20";
	const entries = [numberEntry("note", day, 3)];
	const asked = askedIndicators([note, windowed], day, {
		sessions: [],
		entries,
	});
	assert.deepEqual(journalProgress(asked, entries, day), {
		filled: 1,
		total: 1,
	});
	const inside = askedIndicators([note, windowed], "2026-12-08", {
		sessions: [],
		entries: [numberEntry("note", "2026-12-08", 3)],
	});
	assert.deepEqual(
		journalProgress(
			inside,
			[numberEntry("note", "2026-12-08", 3)],
			"2026-12-08",
		),
		{ filled: 1, total: 2 },
	);
});

test("an indicator on session days is asked once a session is on that day, done or not", () => {
	const day = "2026-12-07";
	const asked = (sessions: ReturnType<typeof session>[]) =>
		askedIndicators([note, onSessionDay], day, { sessions, entries: [] }).map(
			(item) => item.id,
		);
	assert.deepEqual(asked([]), ["note"]);
	assert.deepEqual(asked([session("2026-12-06", true)]), ["note"]);
	assert.deepEqual(asked([session(day, false, "day-2")]), [
		"note",
		"session-day",
	]);
	assert.deepEqual(asked([session(day, true)]), ["note", "session-day"]);
	// A weekly one: a session of its week, up to the day shown
	const weekly = { ...onSessionDay, cadence: "weekly" as const };
	const weeklyAsked = (sessions: ReturnType<typeof session>[]) =>
		askedIndicators([weekly], "2026-12-09", { sessions, entries: [] }).length;
	assert.equal(weeklyAsked([session(day, true)]), 1);
	assert.equal(weeklyAsked([session("2026-12-10", true)]), 0);
	// With a period too: both must hold
	const both = { ...onSessionDay, ask_until: "2026-12-06" };
	assert.equal(
		askedIndicators([both], day, {
			sessions: [session(day, true)],
			entries: [],
		}).length,
		0,
	);
});

test("the form keeps one condition, a period for every cadence, and refuses a period that ends first", () => {
	const draft = draftFromIndicator(onSessionDay);
	assert.equal(draft.askOnSessionDay, true);
	const kept = validateDraft(draft);
	assert.ok(kept.ok && kept.values.ask_on_session_day);
	const withDay = validateDraft({ ...draft, askAfterProgramDayId: "day-1" });
	assert.ok(withDay.ok && !withDay.values.ask_on_session_day);
	const periodic = validateDraft({ ...draft, cadence: "periodic" });
	assert.ok(periodic.ok && !periodic.values.ask_on_session_day);

	const period = validateDraft({
		...draftFromIndicator(windowed),
		cadence: "periodic",
	});
	assert.ok(period.ok);
	if (period.ok) {
		assert.equal(period.values.ask_from, "2026-12-07");
		assert.equal(period.values.ask_until, "2026-12-13");
	}
	const reversed = validateDraft({
		...draftFromIndicator(windowed),
		askFrom: "2026-12-14",
	});
	assert.deepEqual(reversed, {
		ok: false,
		message: "La fin de la période vient après son début.",
		field: "window",
	});
	const plain = validateDraft(draftFromIndicator(note));
	assert.ok(plain.ok);
	if (plain.ok) {
		assert.equal(plain.values.ask_from, null);
		assert.equal(plain.values.ask_until, null);
		assert.equal(plain.values.ask_on_session_day, false);
	}
});

test("a period and a session day read in words", () => {
	const format = (day: string) => day.slice(5);
	assert.equal(windowText(windowed, format), "du 12-07 au 12-13");
	assert.equal(
		windowText({ ask_from: "2026-12-07", ask_until: null }, format),
		"à partir du 12-07",
	);
	assert.equal(
		windowText({ ask_from: null, ask_until: "2026-12-13" }, format),
		"jusqu’au 12-13",
	);
	assert.equal(windowText(note, format), null);
	assert.equal(
		conditionText(onSessionDay, { days: [], indicators: [] }),
		"les jours de séance",
	);
});

test("a multiple choice holds its choices, in the indicator's order, each once", () => {
	const result = normalizeValue(several, ["C", "A", "C"]);
	assert.deepEqual(result, {
		ok: true,
		value: { value_number: null, value_text: null, value_choices: ["A", "C"] },
	});
	assert.deepEqual(normalizeValue(several, "B"), {
		ok: true,
		value: { value_number: null, value_text: null, value_choices: ["B"] },
	});
	assert.deepEqual(normalizeValue(several, []), { ok: true, value: null });
	assert.equal(normalizeValue(several, ["Z"]).ok, false);
	assert.equal(normalizeValue(mood, ["bas"]).ok, false);
	assert.equal(normalizeValue(several, 3).ok, false);
});

test("several choices read, export and count each choice", () => {
	const entry: Entry = {
		indicator_id: "several",
		entry_date: "2026-12-07",
		value_number: null,
		value_text: null,
		value_choices: ["A", "C"],
	};
	assert.deepEqual(choicesOf(entry), ["A", "C"]);
	assert.deepEqual(choicesOf(textEntry("mood", "2026-12-07", "bas")), ["bas"]);
	assert.equal(displayValue(several, entry), "A, C");
	assert.deepEqual(exportValue(several, entry), ["A", "C"]);
	assert.equal(
		exportValue(mood, textEntry("mood", "2026-12-07", "bas")),
		"bas",
	);
	assert.deepEqual(entryRow(textEntry("mood", "2026-12-07", "bas")), {
		indicator_id: "mood",
		entry_date: "2026-12-07",
		value_number: null,
		value_text: "bas",
		value_choices: null,
	});
	const second: Entry = {
		...entry,
		entry_date: "2026-12-08",
		value_choices: ["A"],
	};
	assert.deepEqual(choiceDistribution([entry, second], several, null), [
		{ choice: "A", count: 2, share: 1 },
		{ choice: "B", count: 0, share: 0 },
		{ choice: "C", count: 1, share: 0.5 },
	]);
	const csv = buildJournalCsv([several], [entry]);
	assert.ok(csv.includes('2026-12-07;"A ; C"'), csv);
	const exported = buildExport({
		exportedAt: new Date("2026-12-08T10:00:00Z"),
		indicators: [
			done,
			several,
			{ ...after, ask_after_program_day_id: "day-1" },
			ifYes,
		],
		entries: [entry],
		programs: [
			{
				id: "program-1",
				name: "Programme A",
				archived_at: null,
				program_days: [
					{
						id: "day-1",
						name: "Jour 1",
						position: 1,
						cadence: "free",
						cadence_count: null,
						min_gap_hours: null,
						slots: [],
					},
				],
			},
		],
		activeProgramId: null,
		sessions: [],
		movements: [],
		pathways: [],
	});
	const byName = new Map(
		exported.indicators.map((item) => [item.name, item] as const),
	);
	assert.equal(byName.get("Indicateur D")?.multiple, true);
	assert.deepEqual(byName.get("Indicateur B")?.ask_after, {
		program: "Programme A",
		day: "Jour 1",
	});
	assert.equal(byName.get("Indicateur C")?.ask_if, "Fait");
	assert.equal(byName.get("Fait")?.multiple, undefined);
	assert.deepEqual(exported.journal[0].values["Indicateur D"], ["A", "C"]);
});
