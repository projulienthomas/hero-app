// Periodic indicators (ADR-0003): when the next one comes, what the journal offers on a day, the form
// and what "journal complete" counts. Day keys only: the same in every time zone.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	cadenceText,
	DEFAULT_INTERVAL_DAYS,
	draftFromIndicator,
	emptyDraft,
	routineIndicators,
	validateDraft,
	type Indicator,
} from "./indicators.ts";
import { periodicState, periodicStates } from "./periodic.ts";
import { entryDateFor, journalProgress } from "./values.ts";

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

const monthly = indicator({
	id: "q",
	name: "Indicateur Q",
	cadence: "periodic",
	interval_days: 28,
});

test("a periodic indicator opens once its day has come, and says when the next one comes", () => {
	// Never noted: offered whenever the user wants
	assert.deepEqual(periodicState(28, [], "2026-06-10"), {
		last: null,
		next: null,
		noted: false,
		open: true,
	});
	// Noted on June 1: closed until June 29, never shown as late after
	const noted = ["2026-06-01"];
	assert.equal(periodicState(28, noted, "2026-06-10").open, false);
	assert.equal(periodicState(28, noted, "2026-06-10").next, "2026-06-29");
	assert.equal(periodicState(28, noted, "2026-06-29").open, true);
	assert.equal(periodicState(28, noted, "2026-08-15").open, true);
	// The day it was noted shows its value; going back shows the day as it was
	assert.deepEqual(periodicState(28, noted, "2026-06-01"), {
		last: null,
		next: null,
		noted: true,
		open: true,
	});
	// A value noted later does not close an earlier day
	assert.equal(
		periodicState(28, ["2026-05-01", "2026-06-01"], "2026-05-30").last,
		"2026-05-01",
	);
	assert.equal(
		periodicState(28, ["2026-05-01", "2026-06-01"], "2026-05-30").open,
		true,
	);
});

test("only the periodic indicators of a list get a state, from their own entries", () => {
	const daily = indicator({ id: "d" });
	const states = periodicStates(
		[daily, monthly],
		[
			{ indicator_id: "q", entry_date: "2026-06-01" },
			{ indicator_id: "d", entry_date: "2026-06-09" },
		],
		"2026-06-10",
	);
	assert.equal(states.length, 1);
	assert.equal(states[0].indicator.id, "q");
	assert.equal(states[0].state.next, "2026-06-29");
});

test("a periodic indicator is noted on the day itself and never counts as missing", () => {
	assert.equal(entryDateFor(monthly, "2026-06-10"), "2026-06-10");
	const daily = indicator({ id: "d" });
	const weekly = indicator({ id: "w", cadence: "weekly" });
	assert.deepEqual(
		routineIndicators([daily, monthly, weekly]).map((item) => item.id),
		["d", "w"],
	);
	assert.deepEqual(
		journalProgress(
			routineIndicators([daily, monthly]),
			[
				{
					indicator_id: "d",
					entry_date: "2026-06-10",
					value_number: 3,
					value_text: null,
				},
			],
			"2026-06-10",
		),
		{ filled: 1, total: 1 },
	);
});

test("the form of a periodic indicator: every how many days, from 2 to 365", () => {
	const draft = { ...emptyDraft("scale"), name: "Indicateur Q" };
	assert.equal(draft.intervalDays, String(DEFAULT_INTERVAL_DAYS));
	const daily = validateDraft(draft);
	assert.ok(daily.ok);
	assert.equal(daily.values.interval_days, null);

	const periodic = validateDraft({ ...draft, cadence: "periodic" });
	assert.ok(periodic.ok);
	assert.equal(periodic.values.interval_days, 28);
	for (const typed of ["1", "366", "", "7,5", "deux"]) {
		const result = validateDraft({
			...draft,
			cadence: "periodic",
			intervalDays: typed,
		});
		assert.equal(result.ok, false, typed);
		assert.equal(!result.ok && result.field, "interval");
	}
	// Back from the database, the interval is the one saved
	assert.equal(draftFromIndicator(monthly).intervalDays, "28");
	assert.equal(cadenceText(monthly), "tous les 28 jours");
	assert.equal(cadenceText(indicator({ id: "w", cadence: "weekly" })), "chaque semaine");
	assert.equal(cadenceText(indicator({ id: "d" })), "chaque jour");
});
