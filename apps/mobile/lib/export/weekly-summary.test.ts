import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { CadenceProgram, Criterion } from "../pathway/model.ts";
import type { PathwayInput } from "../pathway/overview.ts";
import {
	periodText,
	weeklySummary,
	type SummaryInput,
	type SummarySession,
} from "./weekly-summary.ts";

// Sessions at local noon: the tests mean the same in UTC, Paris and Auckland (CI runs the three)
const TODAY = "2026-12-13"; // a Sunday
const noon = (day: string) => {
	const [year, month, date] = day.split("-").map(Number);
	return new Date(year, month - 1, date, 12).toISOString();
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

let sessionId = 0;
function session(
	day: string,
	overrides: Partial<SummarySession> = {},
): SummarySession {
	sessionId += 1;
	return {
		id: `s${sessionId}`,
		program_day_id: null,
		date_session: noon(day),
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

function sets(
	values: {
		weight?: number;
		reps?: number;
		seconds?: number;
		side?: string;
		kind?: string;
	}[],
) {
	return values.map((value, index) => ({
		set_order: index,
		kind: value.kind ?? "working",
		side: value.side ?? null,
		weight: value.weight ?? 0,
		reps: value.reps ?? 0,
		duration_seconds: value.seconds ?? null,
	}));
}

// A neutral rehabilitation-like account: a pathway in stages, a daily routine of holds, a journal
const routine: CadenceProgram = {
	id: "p1",
	name: "Programme R",
	archived_at: null,
	program_days: [
		{
			id: "d1",
			name: "Routine A",
			position: 0,
			cadence: "per_day",
			cadence_count: 2,
			min_gap_hours: null,
		},
	],
};

const indicatorA = indicator({
	id: "a",
	name: "Indicateur A",
	lower_is_better: true,
	position: 0,
});
const indicatorB = indicator({
	id: "b",
	name: "Indicateur B",
	kind: "yes_no",
	min_value: null,
	max_value: null,
	position: 1,
});
const indicatorC = indicator({
	id: "c",
	name: "Indicateur C",
	kind: "number",
	unit: "pts",
	min_value: null,
	max_value: null,
	cadence: "weekly",
	position: 2,
});

function rehabInput(): SummaryInput {
	// Indicator A: 6 at the start (four weeks ago), then 2 every day this week but 8 yesterday
	const entries: Entry[] = [];
	for (let offset = 27; offset >= 21; offset -= 1) {
		entries.push({
			indicator_id: "a",
			entry_date: addDays(TODAY, -offset),
			value_number: 6,
			value_text: null,
		});
	}
	for (let offset = 6; offset >= 0; offset -= 1) {
		entries.push({
			indicator_id: "a",
			entry_date: addDays(TODAY, -offset),
			value_number: offset === 1 ? 8 : 2,
			value_text: null,
		});
	}
	entries.push(
		{
			indicator_id: "b",
			entry_date: "2026-12-10",
			value_number: 1,
			value_text: null,
		},
		{
			indicator_id: "b",
			entry_date: "2026-12-11",
			value_number: 0,
			value_text: null,
		},
		{
			indicator_id: "c",
			entry_date: "2026-12-07",
			value_number: 27.5,
			value_text: null,
		},
	);

	const pathway: PathwayInput = {
		id: "pw1",
		name: "Parcours A",
		archived_at: null,
		baseline_from: null,
		baseline_to: null,
		stages: [
			{
				id: "e1",
				position: 0,
				name: "Étape 1",
				expected_days: 28,
				day_ids: ["d1"],
			},
			{
				id: "e2",
				position: 1,
				name: "Étape 2",
				expected_days: null,
				day_ids: [],
			},
		],
		groups: [],
		criteria: [
			criterion({ id: "k1", kind: "min_days", count_min: 14, position: 0 }),
			criterion({
				id: "k2",
				kind: "indicator",
				indicator_id: "a",
				aggregate: "average",
				comparator: "lte",
				threshold: 3,
				window_days: 7,
				min_entries: 5,
				position: 1,
			}),
			criterion({
				id: "k3",
				kind: "manual",
				label: "Geste B sans gêne",
				position: 2,
			}),
			criterion({
				id: "w1",
				role: "watch",
				kind: "indicator",
				indicator_id: "a",
				aggregate: "max",
				comparator: "gte",
				threshold: 7,
				window_days: 3,
				watch_action: "alert",
				label: "Indicateur A à 7 ou plus",
				position: 3,
			}),
		],
		transitions: [
			{
				id: "t1",
				from_stage_id: null,
				to_stage_id: "e1",
				to_stage_name: "Étape 1",
				kind: "start",
				effective_on: "2026-12-08",
				created_at: "2026-12-08T10:00:00Z",
			},
		],
	};

	const hold = (day: string) =>
		session(day, {
			program_day_id: "d1",
			program_day: { name: "Routine A", program: { name: "Programme R" } },
			logged_exercises: [
				{
					created_at: noon(day),
					comment: null,
					movement: {
						name: "Exercice B",
						measure: "duration",
						load_type: "none",
					},
					logged_sets: sets([
						{ seconds: 5, side: "left" },
						{ seconds: 5, side: "left" },
						{ seconds: 5, side: "right" },
						{ seconds: 5, side: "right" },
					]),
				},
			],
		});

	return {
		today: TODAY,
		window: 7,
		indicators: [indicatorA, indicatorB, indicatorC],
		entries,
		programs: [routine],
		sessions: [
			hold("2026-12-12"),
			hold("2026-12-12"),
			hold("2026-12-13"),
			// Before the period: left out
			hold("2026-12-01"),
		],
		pathways: [pathway],
	};
}

test("the period reads in words, across months and years", () => {
	assert.equal(periodText("2026-12-07", "2026-12-13"), "7 au 13 décembre 2026");
	assert.equal(
		periodText("2026-11-16", "2026-12-13"),
		"16 novembre au 13 décembre 2026",
	);
	assert.equal(
		periodText("2026-12-28", "2027-01-03"),
		"28 décembre 2026 au 3 janvier 2027",
	);
	assert.equal(
		periodText("2026-12-01", "2026-12-07"),
		"1er au 7 décembre 2026",
	);
});

test("rehabilitation: stage, criteria with their value, watch rules, journal and holds", () => {
	const text = weeklySummary(rehabInput());

	assert.match(text, /^# Bilan Hero App — 7 au 13 décembre 2026\n/);
	assert.match(text, /## Parcours : Parcours A/);
	assert.match(
		text,
		/Où j’en suis : étape 1 sur 2, « Étape 1 » · jour 6 sur environ 28/,
	);
	assert.match(
		text,
		/### Critères pour passer à la suite \(1 critère sur 3 rempli\)/,
	);
	assert.match(
		text,
		/- \[Pas encore\] Au moins 14 jours dans l’étape — Jour 6 sur 14/,
	);
	// The average of Indicator A since the stage started: 2, 2, 2, 2, 8, 2 → 3, met
	assert.match(
		text,
		/- \[OK\] Moyenne de « Indicateur A » sur 7 jours : 3 ou moins — Moyenne : 3 \(3 ou moins requis\)/,
	);
	assert.match(text, /- \[À confirmer\] Geste B sans gêne\n/);
	assert.match(
		text,
		/### Points de vigilance\n- Déclenché : Indicateur A à 7 ou plus — Valeur la plus haute : 8/,
	);
	assert.match(
		text,
		/## Changements d’étape\n- mar\. 8 déc\. : Parcours A — début, étape « Étape 1 »/,
	);

	// Regularity: the stage started during the period, so the routine shows its sessions only
	assert.match(
		text,
		/- Routine A \(2 fois par jour\) : 3 séances faites \(prévu depuis le 8 déc\.\)/,
	);

	// Journal: one row per day, a dash for a day without a value, the period's summary
	assert.match(text, /\| Jour \| Indicateur A \(0-10\) \| Indicateur B \|/);
	assert.match(text, /\| lun\. 7 déc\. \| 2 \| — \|/);
	assert.match(text, /\| jeu\. 10 déc\. \| 2 \| Oui \|/);
	assert.match(text, /\| sam\. 12 déc\. \| 8 \| — \|/);
	assert.match(text, /\| Sur la période \| moy\. 2,9 \| 1 oui sur 2 \|/);
	assert.match(
		text,
		/- Indicateur A : 2,9 en moyenne sur la période · 6 au début \(du 16 nov\. au 22 nov\.\)/,
	);
	assert.match(
		text,
		/Indicateur C \(chaque semaine\) : semaine du 7 déc\. : 27,5\spts/,
	);

	// Sessions: holds per side, counted once when both sides match
	assert.match(text, /## Séances faites \(3\)/);
	assert.match(text, /### sam\. 12 déc\. — Routine A \(Programme R\)/);
	assert.match(text, /- Exercice B : 2 × 5 s \(par côté\)/);
	assert.doesNotMatch(text, /1er déc\./);
});

test("strength: sessions with loads, no pathway nor journal sections", () => {
	const program: CadenceProgram = {
		id: "p2",
		name: "Programme F",
		archived_at: null,
		program_days: [
			{
				id: "f1",
				name: "Jour A",
				position: 0,
				cadence: "free",
				cadence_count: null,
				min_gap_hours: null,
			},
			{
				id: "f2",
				name: "Jour B",
				position: 1,
				cadence: "free",
				cadence_count: null,
				min_gap_hours: null,
			},
		],
	};
	const input: SummaryInput = {
		today: TODAY,
		window: 14,
		indicators: [],
		entries: [],
		programs: [program],
		pathways: [],
		sessions: [
			session("2026-12-09", {
				program_day_id: "f1",
				program_day: { name: "Jour A", program: { name: "Programme F" } },
				body_weight: 80.5,
				comment: "Bonne séance",
				logged_exercises: [
					{
						created_at: "2026-12-09T10:00:00Z",
						comment: null,
						movement: {
							name: "Exercice A",
							measure: "reps",
							load_type: "external",
						},
						logged_sets: sets([
							{ kind: "warmup", weight: 40, reps: 8 },
							{ weight: 60, reps: 8 },
							{ weight: 60, reps: 8 },
							{ weight: 62.5, reps: 6 },
						]),
					},
					{
						created_at: "2026-12-09T10:30:00Z",
						comment: "Prise large",
						movement: {
							name: "Exercice C",
							measure: "reps",
							load_type: "bodyweight_plus",
						},
						logged_sets: sets([
							{ weight: 0, reps: 10 },
							{ weight: 10, reps: 6 },
						]),
					},
				],
			}),
			// Not done: left out
			session("2026-12-11", { is_done: false, program_day_id: "f2" }),
		],
	};
	const text = weeklySummary(input);

	assert.match(text, /^# Bilan Hero App — 30 novembre au 13 décembre 2026\n/);
	assert.doesNotMatch(text, /## Parcours|## Pistes|## Journal|vigilance/);
	assert.match(text, /- Jours actifs : 1 sur 14/);
	assert.match(text, /## Séances faites \(1\)/);
	assert.match(text, /### mer\. 9 déc\. — Jour A \(Programme F\)/);
	assert.match(text, /Poids du corps : 80,5 kg/);
	assert.match(text, /Note : « Bonne séance »/);
	assert.match(
		text,
		/- Exercice A : 2 × \(60 kg × 8\), 62,5 kg × 6 \+ 1 série d’échauffement/,
	);
	assert.match(text, /- Exercice C : PDC × 10, 10 kg × 6 — « Prise large »/);
});

test("an empty period says so in one line", () => {
	const text = weeklySummary({
		today: TODAY,
		window: 28,
		indicators: [],
		entries: [],
		programs: [],
		sessions: [],
		pathways: [],
	});
	assert.equal(
		text,
		"# Bilan Hero App — 16 novembre au 13 décembre 2026\nLes 28 derniers jours. Données notées dans l’application ; les règles des parcours sont celles que j’ai écrites.\n\nRien de noté sur la période.\n",
	);
});

test("each track has its own stage, criteria and watch rules", () => {
	const input = rehabInput();
	const main = input.pathways[0];
	input.pathways.push({
		...main,
		id: "pw2",
		name: "Piste B",
		transitions: main.transitions.map((transition) => ({
			...transition,
			id: "t2",
		})),
	});
	const text = weeklySummary(input);
	assert.match(text, /## Piste : Piste B\nOù j’en suis : étape 1 sur 2/);
	assert.equal(
		text.match(/- Déclenché : Indicateur A à 7 ou plus/g)?.length,
		2,
	);
});

test("sides: « par côté » only when both sides hold the same sets", () => {
	const exercise = (values: Parameters<typeof sets>[0]) =>
		session(TODAY, {
			logged_exercises: [
				{
					created_at: noon(TODAY),
					comment: null,
					movement: {
						name: "Exercice B",
						measure: "duration",
						load_type: "none",
					},
					logged_sets: sets(values),
				},
			],
		});
	const base = {
		today: TODAY,
		window: 7 as const,
		indicators: [],
		entries: [],
		programs: [],
		pathways: [],
	};
	const left = weeklySummary({
		...base,
		sessions: [exercise([{ seconds: 30, side: "left" }])],
	});
	assert.match(left, /- Exercice B : gauche 30 s\n/);
	const mixed = weeklySummary({
		...base,
		sessions: [
			exercise([
				{ seconds: 30, side: "left" },
				{ seconds: 25, side: "right" },
				{ seconds: 40 },
			]),
		],
	});
	assert.match(mixed, /- Exercice B : 40 s · gauche 30 s · droite 25 s\n/);
});

test("the user's load type of a library movement wins over the library's", () => {
	const text = weeklySummary({
		today: TODAY,
		window: 7,
		indicators: [],
		entries: [],
		programs: [],
		pathways: [],
		movementSettings: [
			{ movement_id: "m-lib", load_type: "external" },
			// Another movement of the same name: its setting does not apply
			{ movement_id: "m-other", load_type: "none" },
			{ movement_id: "m-other-own-lib", load_type: "none" },
		],
		sessions: [
			session(TODAY, {
				logged_exercises: [
					{
						created_at: noon(TODAY),
						comment: null,
						movement: {
							id: "m-lib",
							name: "Exercice D",
							measure: "reps",
							load_type: "none",
						},
						logged_sets: sets([{ weight: 12, reps: 10 }]),
					},
					{
						created_at: noon(TODAY),
						comment: null,
						// The user's own movement with the same name as a library one
						movement: {
							id: "m-other-own",
							name: "Exercice D",
							measure: "reps",
							load_type: "external",
						},
						logged_sets: sets([{ weight: 20, reps: 8 }]),
					},
					{
						created_at: noon(TODAY),
						comment: null,
						movement: {
							id: "m-e",
							name: "Exercice E",
							measure: "reps",
							load_type: "external",
						},
						logged_sets: sets([{ kind: "warmup", weight: 20, reps: 5 }]),
					},
				],
			}),
		],
	});
	assert.match(text, /- Exercice D : 12 kg × 10\n/);
	assert.match(text, /- Exercice D : 20 kg × 8\n/);
	assert.match(text, /- Exercice E : 1 série d’échauffement\n/);
});

test("the streak reads past the period; a stage entered during it shows sessions, not adherence", () => {
	const sessions = Array.from({ length: 10 }, (_, index) =>
		session(addDays(TODAY, -index), { program_day_id: "d1" }),
	);
	const input = rehabInput();
	const text = weeklySummary({
		...input,
		indicators: [],
		entries: [],
		sessions,
	});
	assert.match(text, /- Jours actifs : 7 sur 7 · série en cours de 10 jours/);
	// The stage started on 8 Dec. in a 14-day period: no adherence over days it was not expected
	const longer = weeklySummary({
		...input,
		window: 14,
		indicators: [],
		entries: [],
		sessions,
	});
	assert.match(
		longer,
		/- Routine A \(2 fois par jour\) : 10 séances faites \(prévu depuis le 8 déc\.\)/,
	);
});

test("a day expected over the whole period shows its adherence", () => {
	const daily: CadenceProgram = {
		...routine,
		id: "p3",
		program_days: [{ ...routine.program_days[0], id: "d3", cadence_count: 1 }],
	};
	const text = weeklySummary({
		today: TODAY,
		window: 7,
		indicators: [],
		entries: [],
		programs: [daily],
		pathways: [],
		sessions: [0, 1, 2, 4].map((offset) =>
			session(addDays(TODAY, -offset), { program_day_id: "d3" }),
		),
	});
	assert.match(
		text,
		/- Routine A \(1 fois par jour\) : 4 sur 7 prévues \(57 %\)/,
	);
});

test("a performance criterion reads the best session of its movement, with its value", () => {
	const input = rehabInput();
	input.pathways[0].criteria.push(
		criterion({
			id: "perf",
			kind: "performance",
			movement_id: "m-b",
			movement: { name: "Exercice B" },
			perf_metric: "reps",
			perf_sets: 3,
			perf_reps: 20,
		}),
	);
	input.sessions.push(
		session(addDays(TODAY, -1), {
			logged_exercises: [
				{
					created_at: noon(addDays(TODAY, -1)),
					comment: null,
					movement: { id: "m-b", name: "Exercice B", measure: "reps" },
					logged_sets: sets([{ reps: 20 }, { reps: 18 }, { reps: 18 }]),
				},
			],
		}),
	);
	const text = weeklySummary(input);
	assert.match(
		text,
		/« Exercice B » : 3 séries d’au moins 20 répétitions[^\n]*Actuel : 3×18 sur 3×20/,
	);
});

test("a session says its place, and an exercise the variant it was of", () => {
	const text = weeklySummary({
		today: TODAY,
		window: 7,
		indicators: [],
		entries: [],
		programs: [],
		pathways: [],
		sessions: [
			session(TODAY, {
				place: { name: "Lieu A" },
				logged_exercises: [
					{
						created_at: noon(TODAY),
						comment: null,
						slot: { movement_id: "m-a", movement: { id: "m-a", name: "Exercice A" } },
						movement: { id: "m-b", name: "Exercice B", measure: "reps", load_type: "external" },
						logged_sets: sets([{ weight: 4, reps: 12 }]),
					},
					{
						created_at: noon(TODAY),
						comment: null,
						slot: { movement_id: "m-c", movement: { id: "m-c", name: "Exercice C" } },
						movement: { id: "m-c", name: "Exercice C", measure: "reps", load_type: "external" },
						logged_sets: sets([{ weight: 10, reps: 8 }]),
					},
				],
			}),
		],
	});
	assert.match(text, /Lieu : Lieu A\n/);
	assert.match(text, /- Exercice B \(variante de Exercice A\) : 4 kg × 12\n/);
	assert.match(text, /- Exercice C : 10 kg × 8/);
});
