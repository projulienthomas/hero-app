import assert from "node:assert/strict";
import { test } from "node:test";

import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { CadenceProgram, Criterion } from "../pathway/model.ts";
import type { PathwayInput } from "../pathway/overview.ts";
import {
	daysText,
	weekLabel,
	weekRange,
	weekSummaryText,
	type WeekSession,
	type WeekSummaryInput,
} from "./week-summary.ts";

// Sessions at local noon: the tests mean the same in UTC, Paris and Auckland (CI runs the three)
const WEEK_END = "2026-12-13"; // a Sunday
const at = (day: string, hour: number, minute = 0) => {
	const [year, month, date] = day.split("-").map(Number);
	return new Date(year, month - 1, date, hour, minute).toISOString();
};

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

function criterion(
	overrides: Partial<Criterion> & Pick<Criterion, "id" | "kind">,
): Criterion {
	return {
		stage_id: "e1",
		group_id: null,
		role: "advance",
		position: 0,
		label: null,
		indicator_id: null,
		aggregate: null,
		comparator: null,
		threshold: null,
		reference: "value",
		window_days: null,
		count_min: null,
		count_max: null,
		min_entries: null,
		program_day_id: null,
		session_measure: null,
		watch_action: null,
		confirmed_on: null,
		...overrides,
	};
}

const entry = (
	indicatorId: string,
	day: string,
	value: number | null,
	text: string | null = null,
): Entry => ({
	indicator_id: indicatorId,
	entry_date: day,
	value_number: value,
	value_text: text,
});

let sessionId = 0;
function session(
	day: string,
	overrides: Partial<WeekSession> = {},
): WeekSession {
	sessionId += 1;
	return {
		id: `s${sessionId}`,
		program_day_id: null,
		date_session: at(day, 12),
		started_at: null,
		ended_at: null,
		label: null,
		body_weight: null,
		comment: null,
		is_done: true,
		program_day: null,
		logged_exercises: [],
		...overrides,
	};
}

/** A strength exercise: working sets at these loads, and a warm-up set heavier than none */
function lifted(name: string, id: string, weights: number[], warmup = 0) {
	return {
		created_at: at(WEEK_END, 12),
		comment: null,
		movement: { id, name, measure: "reps", load_type: "external" },
		logged_sets: [
			...(warmup > 0
				? [
						{
							set_order: 0,
							kind: "warmup",
							side: null,
							weight: warmup,
							reps: 5,
							duration_seconds: null,
						},
					]
				: []),
			...weights.map((weight, index) => ({
				set_order: index + 1,
				kind: "working",
				side: null,
				weight,
				reps: 8,
				duration_seconds: null,
			})),
		],
	};
}

const programs: CadenceProgram[] = [
	{
		id: "p1",
		name: "Programme P",
		archived_at: null,
		program_days: [
			{
				id: "dA",
				name: "Jour A",
				position: 0,
				cadence: "per_day",
				cadence_count: 1,
				min_gap_hours: null,
			},
			{
				id: "dB",
				name: "Jour B",
				position: 1,
				cadence: "per_day",
				cadence_count: 3,
				min_gap_hours: 3,
			},
			{
				id: "dC",
				name: "Jour C",
				position: 2,
				cadence: "per_week",
				cadence_count: 2,
				min_gap_hours: null,
			},
			{
				id: "dD",
				name: "Jour D",
				position: 3,
				cadence: "free",
				cadence_count: null,
				min_gap_hours: null,
			},
		],
	},
];

function pathway(
	id: string,
	name: string,
	overrides: Partial<PathwayInput> = {},
): PathwayInput {
	return {
		id,
		name,
		archived_at: null,
		baseline_from: null,
		baseline_to: null,
		stages: [
			{
				id: `${id}e1`,
				position: 0,
				name: "Étape 1",
				expected_days: null,
				day_ids: [],
			},
			{
				id: `${id}e2`,
				position: 1,
				name: "Étape 2",
				expected_days: 28,
				day_ids: [],
			},
		],
		groups: [],
		criteria: [],
		transitions: [],
		...overrides,
	};
}

function emptyInput(
	overrides: Partial<WeekSummaryInput> = {},
): WeekSummaryInput {
	return {
		weekEnd: WEEK_END,
		indicators: [],
		entries: [],
		programs: [],
		sessions: [],
		pathways: [],
		...overrides,
	};
}

test("weeks: the last 7 days, then the weeks before, with a short label", () => {
	assert.deepEqual(weekRange(WEEK_END, 0), {
		from: "2026-12-07",
		to: "2026-12-13",
	});
	assert.deepEqual(weekRange("2026-12-15", 2), {
		from: "2026-11-25",
		to: "2026-12-01",
	});
	assert.equal(weekLabel("2026-12-07", "2026-12-13"), "7-13 déc.");
	assert.equal(weekLabel("2026-11-25", "2026-12-01"), "25 nov.-1er déc.");
});

test("days in a row read as one span", () => {
	assert.equal(daysText(["2026-12-09"]), "9 déc.");
	assert.equal(
		daysText(["2026-12-13", "2026-12-07", "2026-12-11", "2026-12-12"]),
		"7 déc., du 11 au 13 déc.",
	);
	assert.equal(
		daysText(["2026-11-30", "2026-12-01"]),
		"du 30 nov. au 1er déc.",
	);
});

test("an empty week: only the dates and the line for the remarks", () => {
	assert.equal(
		weekSummaryText(emptyInput()),
		"Résumé de la semaine : 7 au 13 décembre 2026\n\nRemarques :\n",
	);
	// A program with nothing done that week: what each day expected, none done
	assert.equal(
		weekSummaryText(emptyInput({ programs })),
		[
			"Résumé de la semaine : 7 au 13 décembre 2026",
			"",
			"Séances (faites/prévues) :",
			"- Jour A : 0/7",
			"- Jour B : 0/21",
			"- Jour C : 0/2",
			"",
			"Remarques :",
			"",
		].join("\n"),
	);
});

test("indicators: average and days filled, pinned first, missing days counted", () => {
	const a = indicator({ id: "a", name: "Indicateur A", position: 0 });
	const b = indicator({
		id: "b",
		name: "Indicateur B",
		kind: "yes_no",
		min_value: null,
		max_value: null,
		position: 1,
	});
	const c = indicator({
		id: "c",
		name: "Indicateur C",
		kind: "choice",
		min_value: null,
		max_value: null,
		choices: ["Choix 1", "Choix 2"],
		position: 2,
	});
	const d = indicator({
		id: "d",
		name: "Indicateur D",
		kind: "number",
		unit: "h",
		min_value: null,
		max_value: null,
		position: 3,
		pinned: true,
	});
	const e = indicator({ id: "e", name: "Indicateur E", position: 4 });
	const weekly = indicator({
		id: "w",
		name: "Indicateur W",
		kind: "number",
		unit: "kg",
		min_value: null,
		max_value: null,
		cadence: "weekly",
		position: 5,
	});
	const periodic = indicator({
		id: "q",
		name: "Indicateur Q",
		cadence: "periodic",
		position: 6,
	});
	const old = indicator({
		id: "o",
		name: "Indicateur O",
		cadence: "weekly",
		position: 7,
	});
	const archived = indicator({
		id: "x",
		name: "Indicateur X",
		position: 8,
		archived_at: "2026-11-01T00:00:00Z",
	});
	const text = weekSummaryText(
		emptyInput({
			indicators: [a, b, c, d, e, weekly, periodic, old, archived],
			entries: [
				entry("a", "2026-12-07", 2),
				entry("a", "2026-12-09", 3),
				entry("a", "2026-12-13", 4.5),
				// Outside the week: left out
				entry("a", "2026-12-06", 10),
				entry("a", "2026-12-14", 10),
				entry("b", "2026-12-08", 1),
				entry("b", "2026-12-09", 0),
				entry("b", "2026-12-10", 1),
				entry("c", "2026-12-08", null, "Choix 2"),
				entry("c", "2026-12-09", null, "Choix 1"),
				entry("c", "2026-12-10", null, "Choix 2"),
				entry("d", "2026-12-10", 7.25),
				entry("w", "2026-11-23", 70),
				entry("w", "2026-12-07", 71.5),
				entry("q", "2026-11-20", 6),
				// 29 days before the end of the week: too old
				entry("o", "2026-11-15", 3),
			],
		}),
	);
	assert.equal(
		text,
		[
			"Résumé de la semaine : 7 au 13 décembre 2026",
			"",
			"Journal (moyenne sur 7 jours, jours notés) :",
			"- Indicateur D : 7,3 h (1/7 j)",
			"- Indicateur A : 3,2 (3/7 j)",
			"- Indicateur B : 2 oui (3/7 j)",
			"- Indicateur C : surtout « Choix 2 » (3/7 j)",
			"- Indicateur E : rien de noté (0/7 j)",
			"",
			"Suivi hebdomadaire et ponctuel (28 derniers jours) :",
			"- Indicateur W : 71,5 kg (7 déc.)",
			"- Indicateur Q : 6 (20 nov.)",
			"",
			"Remarques :",
			"",
		].join("\n"),
	);
});

test("sessions: done against the cadence, three times a day, top loads and minutes", () => {
	const dayA = (day: string, weights: number[], warmup = 0) =>
		session(day, {
			program_day_id: "dA",
			started_at: at(day, 12),
			ended_at: at(day, 12, 45),
			logged_exercises: [
				lifted("Mouvement 1", "m1", weights, warmup),
				lifted("Mouvement 2", "m2", [20, 22.5]),
			],
		});
	const dayB = (day: string, hour: number) =>
		session(day, {
			program_day_id: "dB",
			date_session: at(day, hour),
			started_at: at(day, hour),
			ended_at: at(day, hour, 10),
		});
	const text = weekSummaryText(
		emptyInput({
			programs,
			sessions: [
				dayA("2026-12-07", [60, 62.5]),
				// A warm-up heavier than the working sets is not the top load
				dayA("2026-12-09", [57.5], 80),
				dayA("2026-12-10", [60]),
				dayA("2026-12-12", [60]),
				dayA("2026-12-13", [61]),
				// Not done: left out
				{ ...dayA("2026-12-11", [100]), is_done: false },
				...["2026-12-07", "2026-12-08", "2026-12-09"].flatMap((day) => [
					dayB(day, 8),
					dayB(day, 12),
					dayB(day, 18),
				]),
				// No start: counted, no minutes
				session("2026-12-10", { program_day_id: "dC" }),
				session("2026-12-11", { program_day_id: "dD" }),
				session("2026-12-12", { label: "Séance libre" }),
			],
		}),
	);
	assert.equal(
		text,
		[
			"Résumé de la semaine : 7 au 13 décembre 2026",
			"",
			"Séances (faites/prévues) :",
			"- Jour A : 5/7 · 225 min",
			"  Charge max : Mouvement 1 62,5 kg · Mouvement 2 22,5 kg",
			"- Jour B : 9/21 · 90 min",
			"- Jour C : 1/2",
			"- Jour D : 1 séance",
			"- Hors programme : 1 séance",
			"",
			"Remarques :",
			"",
		].join("\n"),
	);
});

test("several pathways: where each stands, and the watch rules held with their days", () => {
	const a = indicator({ id: "a", name: "Indicateur A" });
	const main = pathway("pw1", "Parcours A", {
		transitions: [
			{
				id: "t1",
				from_stage_id: null,
				to_stage_id: "pw1e1",
				to_stage_name: "Étape 1",
				kind: "start",
				effective_on: "2026-11-20",
				created_at: "2026-11-20T10:00:00Z",
			},
			{
				id: "t2",
				from_stage_id: "pw1e1",
				to_stage_id: "pw1e2",
				to_stage_name: "Étape 2",
				kind: "advance",
				effective_on: "2026-12-02",
				created_at: "2026-12-02T10:00:00Z",
			},
		],
		criteria: [
			criterion({
				id: "w1",
				stage_id: null,
				role: "watch",
				kind: "indicator",
				indicator_id: "a",
				aggregate: "max",
				comparator: "gte",
				threshold: 7,
				window_days: 1,
				watch_action: "alert",
				label: "Indicateur A à 7 ou plus",
			}),
		],
	});
	const track = pathway("pw2", "Piste B");
	const text = weekSummaryText(
		emptyInput({
			indicators: [a],
			entries: [
				entry("a", "2026-12-08", 8),
				entry("a", "2026-12-09", 7),
				entry("a", "2026-12-10", 2),
				entry("a", "2026-12-12", 9),
			],
			pathways: [main, track],
		}),
	);
	assert.equal(
		text,
		[
			"Résumé de la semaine : 7 au 13 décembre 2026",
			"Parcours A : étape 2/2 « Étape 2 », jour 12",
			"Piste B : non commencé",
			"",
			"Journal (moyenne sur 7 jours, jours notés) :",
			"- Indicateur A : 6,5 (4/7 j)",
			"",
			"Vigilance :",
			"- Indicateur A à 7 ou plus (Parcours A) : du 8 au 9 déc., 12 déc.",
			"",
			"Remarques :",
			"",
		].join("\n"),
	);
	// The same pathway alone, a week without anything held
	assert.match(
		weekSummaryText(
			emptyInput({
				weekEnd: "2026-12-06",
				indicators: [a],
				entries: [entry("a", "2026-12-03", 1)],
				pathways: [main],
			}),
		),
		/Parcours A : étape 2\/2 « Étape 2 », jour 5\n[\s\S]*Vigilance : aucune règle déclenchée\n/,
	);
});
