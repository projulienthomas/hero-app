import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { CriterionResult } from "../pathway/criteria.ts";
import type { SessionFact } from "../pathway/model.ts";
import { homeMetrics, type MetricsSource } from "./metrics-data.ts";

// A Wednesday; its week starts on 2026-12-14
const TODAY = "2026-12-16";

function indicator(id: string, overrides: Partial<Indicator> = {}): Indicator {
	return {
		id,
		name: `Indicateur ${id}`,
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

const entry = (id: string, daysAgo: number, value: number) => ({
	indicator_id: id,
	entry_date: addDays(TODAY, -daysAgo),
	value_number: value,
	value_text: null,
});

const session = (day: string, done = true): SessionFact => ({
	id: `s-${day}`,
	programDayId: null,
	day,
	at: 0,
	done,
});

const source = (overrides: Partial<MetricsSource> = {}): MetricsSource => ({
	today: TODAY,
	indicators: [],
	entries: [],
	facts: [],
	followed: [],
	...overrides,
});

const ids = (overrides: Partial<MetricsSource>) =>
	homeMetrics(source(overrides)).map((metric) => metric.id);

test("nothing noted nor done lately: no cell", () => {
	assert.deepEqual(ids({}), []);
	assert.deepEqual(
		ids({
			indicators: [indicator("a")],
			entries: [entry("a", 14, 5)],
			facts: [session(addDays(TODAY, -90)), session(TODAY, false)],
		}),
		[],
	);
});

test("pinned first, then what the stage reads, then the journal's order, four at most", () => {
	const all = ["a", "b", "c", "d", "e"];
	const criterion = { indicator_id: "d" } as CriterionResult["criterion"];
	const data = {
		indicators: all.map((id) => indicator(id, { pinned: id === "e" })),
		entries: all.map((id) => entry(id, 0, 5)),
		followed: [
			{
				overview: {
					evaluation: {
						advance: [{ criterion } as CriterionResult],
						groups: [],
						watch: [],
					},
				},
			},
		],
	};
	assert.deepEqual(ids(data), ["e", "d", "a", "b"]);
	assert.deepEqual(ids({ ...data, facts: [session(TODAY)] }), [
		"e",
		"d",
		"a",
		"sessions",
	]);
});

test("choices, periodic checks, ended periods and unpinned yes / no are left out", () => {
	assert.deepEqual(
		ids({
			indicators: [
				indicator("a", { kind: "choice", pinned: true }),
				indicator("b", { cadence: "periodic", pinned: true }),
				indicator("c", { ask_until: addDays(TODAY, -1) }),
				indicator("d", { kind: "yes_no" }),
				indicator("e", { kind: "yes_no", pinned: true }),
			],
			entries: ["a", "b", "c", "d", "e"].map((id) => entry(id, 0, 1)),
		}),
		["e"],
	);
});

test("a day without a value cuts the line, and the latest value keeps its day", () => {
	const [metric] = homeMetrics(
		source({
			indicators: [indicator("a")],
			entries: [entry("a", 6, 10), entry("a", 5, 0), entry("a", 2, 5)],
		}),
	);
	assert.equal(metric.value, "5");
	assert.equal(metric.unit, "/ 10");
	assert.equal(metric.when, "Le 14 déc.");
	assert.ok(metric.chart.kind === "line");
	assert.deepEqual(
		metric.chart.runs.map((run) => run.map((point) => point.y)),
		[[1, 0], [0.5]],
	);
	// Two days before the end of the chart, not at its edge
	assert.equal(metric.chart.runs[1][0].x, 11 / 13);
	assert.equal(
		metric.spoken,
		"Indicateur a : 5 sur 10, le 14 déc. ; sur 14 jours : 3 valeurs, moyenne 5.",
	);
});

test("a weekly number links two weeks in a row and stays in the middle when it is flat", () => {
	const [metric] = homeMetrics(
		source({
			indicators: [
				indicator("a", { kind: "number", cadence: "weekly", unit: "h" }),
			],
			entries: [entry("a", 9, 7.5), entry("a", 2, 7.5)],
		}),
	);
	assert.equal(metric.value, "7,5");
	assert.equal(metric.unit, "h");
	assert.equal(metric.when, "Cette semaine");
	assert.ok(metric.chart.kind === "line");
	assert.deepEqual(metric.chart.runs, [
		[
			{ x: 6 / 7, y: 0.5 },
			{ x: 1, y: 0.5 },
		],
	]);
});

test("sessions: done ones by week, no week before the first one, an empty week at zero", () => {
	const [metric] = homeMetrics(
		source({
			facts: [
				session("2026-12-01"),
				session("2026-12-02"),
				session("2026-12-14"),
				session("2026-12-15", false),
			],
		}),
	);
	assert.equal(metric.value, "1");
	assert.equal(metric.label, "Séances cette semaine");
	assert.equal(metric.when, "Sur 3 semaines");
	assert.equal(metric.span, "3 au total");
	assert.ok(metric.chart.kind === "bars");
	assert.deepEqual(
		metric.chart.bars.map((bar) => bar.y),
		[1, 0, 0.5],
	);
});

test("weekly bars fill the labelled period, including an empty current week", () => {
	const [metric] = homeMetrics(
		source({ facts: [session("2026-12-01"), session("2026-12-08")] }),
	);
	assert.ok(metric.chart.kind === "bars");
	assert.equal(metric.value, "0");
	assert.deepEqual(metric.chart.bars, [
		{ x: 1 / 6, y: 1 },
		{ x: 0.5, y: 1 },
		{ x: 5 / 6, y: 0 },
	]);
});

test("a single week is centred and is not padded with fictitious weeks", () => {
	const [metric] = homeMetrics(source({ facts: [session(TODAY)] }));
	assert.ok(metric.chart.kind === "bars");
	assert.deepEqual(metric.chart.bars, [{ x: 0.5, y: 1 }]);
	assert.equal(metric.when, "Depuis lundi");
});

test("an isolated reading at the start of the period stays there", () => {
	const [metric] = homeMetrics(
		source({ indicators: [indicator("a")], entries: [entry("a", 13, 0)] }),
	);
	assert.ok(metric.chart.kind === "line");
	assert.deepEqual(metric.chart.runs, [[{ x: 0, y: 0 }]]);
});
