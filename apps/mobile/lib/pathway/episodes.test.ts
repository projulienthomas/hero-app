// Episodes and a steadier rolling reference (ADR-0015): a rolling reference read further back and
// capped at the pathway's period plus an offset, and episode criteria and watch rules (episode days
// counted, the current episode's length, the episodes begun in a window), evaluated, written in words,
// checked, imported and exported. Neutral names only.
import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import {
	evaluateCriterion,
	evaluateStage,
	referenceOf,
	type EvalContext,
} from "./criteria.ts";
import {
	cleanCriterion,
	criterionDraft,
	criterionIssue,
	newCriterion,
	type CriterionDraft,
	type PathwayDocument,
} from "./document.ts";
import { episodeIssues, pathwayIssues } from "./editor-checks.ts";
import { errorText, parseImport, type ImportDocument } from "./import.ts";
import {
	planImport,
	type ExistingPathway,
	type ImportContext,
	type ImportStep,
	type PlanResult,
} from "./import-plan.ts";
import type { Criterion } from "./model.ts";
import { exportPathways, type PathwayForExport } from "./transfer.ts";

const TODAY = "2026-06-30";

function criterion(overrides: Partial<Criterion>): Criterion {
	return {
		id: "c1",
		stage_id: "e1",
		group_id: null,
		role: "advance",
		kind: "indicator",
		position: 0,
		label: null,
		indicator_id: "a",
		aggregate: "average",
		comparator: "gte",
		threshold: 2,
		reference: "baseline",
		window_days: 7,
		count_min: null,
		count_max: null,
		min_entries: 1,
		program_day_id: null,
		session_measure: null,
		watch_action: null,
		confirmed_on: null,
		reference_mode: "absolute",
		reference_days: 7,
		reference_stat: "mean",
		exclude_indicator_id: null,
		end_comparator: null,
		end_threshold: null,
		end_count: null,
		reference_cap_plus: null,
		reference_offset_days: null,
		episode_rule_ids: null,
		...overrides,
	};
}

/** A watch rule of every stage: « Indicateur A » at 6 or more on the day itself */
const HIGH = criterion({
	id: "w1",
	stage_id: null,
	role: "watch",
	watch_action: "alert",
	label: "Hausse A",
	reference: "value",
	reference_days: null,
	reference_stat: null,
	threshold: 6,
	window_days: 1,
});

/** An episode criterion reading HIGH and « Indicateur B » */
function episode(overrides: Partial<Criterion>): Criterion {
	return criterion({
		id: "ep",
		kind: "episode",
		indicator_id: "b",
		episode_rule_ids: ["w1"],
		aggregate: "matching_days",
		comparator: null,
		threshold: null,
		reference: "value",
		reference_days: null,
		reference_stat: null,
		count_max: 0,
		window_days: 14,
		min_entries: 10,
		...overrides,
	});
}

const value = (indicatorId: string, date: string, number: number): Entry => ({
	indicator_id: indicatorId,
	entry_date: date,
	value_number: number,
	value_text: null,
});

/** Values of an indicator from `from`, one a day */
const series = (from: string, values: (number | null)[], id = "a") =>
	values.flatMap((number, i) =>
		number === null ? [] : [value(id, addDays(from, i), number)],
	);

function context(
	entries: Entry[],
	overrides: Partial<EvalContext> = {},
): EvalContext {
	return {
		today: TODAY,
		enteredOn: "2026-05-01",
		indicators: [
			{
				id: "a",
				name: "Indicateur A",
				kind: "scale",
				unit: null,
				cadence: "daily",
			},
			{
				id: "b",
				name: "Indicateur B",
				kind: "yes_no",
				unit: null,
				cadence: "daily",
			},
		],
		entries,
		sessions: [],
		days: [],
		stageDayIds: [],
		baseline: null,
		rules: [HIGH],
		...overrides,
	};
}

// A rolling reference read further back, and capped ---------------------------------------------

test("a rolling reference with an offset reads the days further back", () => {
	const entries = series("2026-06-10", [
		...Array(7).fill(2),
		...Array(7).fill(9),
	]);
	const c = criterion({ reference_offset_days: 7 });
	// The window starts on the 24th: 7 days skipped (17th to 23rd), then the 10th to the 16th
	assert.equal(referenceOf(c, context(entries), "2026-06-24"), 2);
	assert.equal(
		referenceOf(
			{ ...c, reference_offset_days: null },
			context(entries),
			"2026-06-24",
		),
		9,
	);
	// Nothing that far back: no reference
	assert.equal(referenceOf(c, context(entries), "2026-06-17"), null);
});

test("a capped rolling reference takes the lower of itself and the period plus the offset", () => {
	const entries = [
		...series("2026-05-01", Array(7).fill(1)),
		...series("2026-06-17", Array(7).fill(4)),
	];
	const c = criterion({ reference_cap_plus: 1 });
	const withPeriod = context(entries, {
		baseline: { from: "2026-05-01", to: "2026-05-07" },
	});
	assert.equal(referenceOf(c, withPeriod, "2026-06-24"), 2);
	// A cap above the rolling reference changes nothing
	assert.equal(
		referenceOf({ ...c, reference_cap_plus: 10 }, withPeriod, "2026-06-24"),
		4,
	);
	// Without a value over the period, or without a period: the rolling reference alone
	const emptyPeriod = context(entries, {
		baseline: { from: "2026-04-01", to: "2026-04-07" },
	});
	assert.equal(referenceOf(c, emptyPeriod, "2026-06-24"), 4);
	assert.equal(referenceOf(c, context(entries), "2026-06-24"), 4);
});

test("a slow rise is caught against the capped reference, missed against the rolling one", () => {
	const entries = [
		...series("2026-05-01", Array(7).fill(1)),
		...series("2026-06-17", [...Array(7).fill(4), ...Array(7).fill(5)]),
	];
	const ctx = context(entries, {
		baseline: { from: "2026-05-01", to: "2026-05-07" },
	});
	const capped = evaluateCriterion(criterion({ reference_cap_plus: 1 }), ctx);
	assert.equal(capped.status, "met");
	assert.equal(capped.reference, 2);
	const rolling = evaluateCriterion(criterion({}), ctx);
	assert.equal(rolling.status, "not_met");
	assert.equal(rolling.reference, 4);
	assert.equal(
		capped.rule,
		"Moyenne de « Indicateur A » sur 7 jours : écart avec la moyenne des 7 jours précédents (au plus la période de référence +1) de 2 ou plus",
	);
	assert.equal(
		evaluateCriterion(
			criterion({
				reference_offset_days: 7,
				reference_days: 14,
				reference_stat: "median",
				exclude_indicator_id: "b",
				reference_cap_plus: 1.5,
			}),
			ctx,
		).rule,
		"Moyenne de « Indicateur A » sur 7 jours : écart avec la médiane des 14 jours précédents, 7 jours plus tôt (sans les jours « Indicateur B », au plus la période de référence +1,5) de 2 ou plus",
	);
});

// Episode days -----------------------------------------------------------------------------------

test("an episode day is a watch rule triggered or the yes / no indicator at « oui »", () => {
	// The last 14 days: « Indicateur A » at 3, at 7 on the 25th; « Indicateur B » always « non »
	const a = series("2026-06-17", [3, 3, 3, 3, 3, 3, 3, 3, 7, 3, 3, 3, 3, 3]);
	const b = series("2026-06-17", Array(14).fill(0), "b");
	let result = evaluateCriterion(episode({}), context([...a, ...b]));
	// The rule triggered without « Indicateur B » ticked: the day still counts
	assert.equal(result.status, "not_met");
	assert.equal(result.value, 1);
	assert.equal(result.text, "1 jour d’épisode sur 14");
	assert.equal(
		result.rule,
		"Aucun jour d’épisode sur 14 jours (« Hausse A » déclenché, ou « Indicateur B » à oui)",
	);

	// Without the rule, only « Indicateur B » is read: no episode day
	result = evaluateCriterion(
		episode({ episode_rule_ids: [] }),
		context([...a, ...b]),
	);
	assert.equal(result.status, "met");
	assert.equal(result.value, 0);

	// « Indicateur B » at « oui » on another day: two episode days
	const ticked = b.map((entry) =>
		entry.entry_date === "2026-06-20" ? { ...entry, value_number: 1 } : entry,
	);
	result = evaluateCriterion(
		episode({ count_max: null, count_min: 2 }),
		context([...a, ...ticked]),
	);
	assert.equal(result.status, "met");
	assert.equal(result.value, 2);
});

test("an episode needs enough days with something read", () => {
	const a = series("2026-06-26", [3, 3, 3, 3, 3]);
	const result = evaluateCriterion(episode({}), context(a));
	assert.equal(result.status, "insufficient_data");
	assert.equal(result.text, "5 jours renseignés sur 10 nécessaires");
	assert.equal(result.progress, 0.5);
	// Nothing to read at all
	const none = evaluateCriterion(
		episode({ episode_rule_ids: ["gone"], indicator_id: null }),
		context(a),
	);
	assert.equal(none.status, "insufficient_data");
	assert.equal(none.text, "Points de vigilance introuvables");
});

test("the current episode runs up to the last day with something read", () => {
	const c = episode({
		role: "watch",
		stage_id: null,
		watch_action: "retreat",
		indicator_id: null,
		aggregate: "consecutive_days",
		count_min: 3,
		count_max: null,
		window_days: 28,
		min_entries: 3,
	});
	// Three days at 7 up to yesterday, nothing noted today yet
	const a = series("2026-06-20", [3, 3, 3, 3, 3, 3, 3, 7, 7, 7]);
	let result = evaluateCriterion(c, context(a));
	assert.equal(result.status, "met");
	assert.equal(result.since, "2026-06-27");
	assert.equal(result.text, "Épisode depuis le 27 juin (3 jours)");
	assert.equal(
		result.rule,
		"Un épisode d’au moins 3 jours de suite, sur 28 jours (« Hausse A » déclenché)",
	);
	// Today back under the rule: the episode is over
	result = evaluateCriterion(c, context([...a, value("a", TODAY, 3)]));
	assert.equal(result.status, "not_met");
	assert.equal(result.text, "0 jour d’épisode de suite sur 3");
	// Two days only
	result = evaluateCriterion(
		c,
		context(a.slice(1).filter((e) => e.entry_date !== "2026-06-27")),
	);
	assert.equal(result.status, "not_met");
	assert.equal(result.value, 2);
});

test("episodes begun in the window are counted from their first day", () => {
	const c = episode({
		role: "watch",
		stage_id: null,
		watch_action: "alert",
		indicator_id: null,
		aggregate: "starts",
		count_min: 3,
		count_max: null,
		window_days: 28,
		min_entries: 7,
	});
	// 28 days at 3, at 7 on the 10th and 11th (one episode), the 20th and the 29th
	const values = Array(28).fill(3);
	for (const day of [7, 8, 17, 26]) values[day] = 7;
	const a = series("2026-06-03", values);
	let result = evaluateCriterion(c, context(a));
	assert.equal(result.status, "met");
	assert.equal(result.value, 3);
	assert.equal(result.text, "3 épisodes commencés (3 requis)");
	assert.equal(
		result.rule,
		"Au moins 3 épisodes commencés sur 28 jours (« Hausse A » déclenché)",
	);
	// An episode under way since the day before the window did not begin in it
	const opening = [...values];
	opening[0] = 7;
	assert.equal(
		evaluateCriterion(c, context(series("2026-06-03", opening))).value,
		4,
	);
	assert.equal(
		evaluateCriterion(
			c,
			context([value("a", "2026-06-02", 7), ...series("2026-06-03", opening)]),
		).value,
		3,
	);
	// Not enough days read
	result = evaluateCriterion(c, context(a.slice(-5)));
	assert.equal(result.status, "insufficient_data");
});

test("a stage evaluates its episodes against the pathway's watch rules", () => {
	const a = series("2026-06-17", [3, 3, 3, 3, 3, 3, 3, 3, 7, 3, 3, 3, 3, 3]);
	const ctx = context(a);
	delete ctx.rules;
	const evaluation = evaluateStage(
		"e1",
		[HIGH, episode({ indicator_id: null })],
		[],
		ctx,
	);
	assert.equal(evaluation.advance[0].status, "not_met");
	assert.equal(evaluation.advance[0].value, 1);
	assert.equal(evaluation.passable, false);
});

// The document and the editors -------------------------------------------------------------------

test("an episode is checked and cleaned like the database's shape", () => {
	const draft = newCriterion("x", "episode", "watch");
	assert.equal(
		criterionIssue(draft, { weekly: false, hasBaseline: false })?.field,
		"episode_rule_ids",
	);
	const reading = { ...draft, episode_rule_ids: ["w1"] };
	assert.equal(
		criterionIssue(reading, { weekly: false, hasBaseline: false }),
		null,
	);
	assert.equal(
		criterionIssue(
			{ ...reading, aggregate: "starts", count_max: null, count_min: 30 },
			{ weekly: false, hasBaseline: false },
		)?.message,
		"Le nombre d’épisodes va de 1 à la taille de la fenêtre.",
	);
	const cleaned = cleanCriterion({
		...reading,
		aggregate: "consecutive_days",
		count_min: 3,
		comparator: "gte",
		threshold: 2,
	});
	assert.equal(cleaned.comparator, null);
	assert.equal(cleaned.threshold, null);
	assert.equal(cleaned.count_max, null);
	assert.deepEqual(cleaned.episode_rule_ids, ["w1"]);
	// Read back from a row, the same
	assert.deepEqual(
		criterionDraft({
			...cleaned,
			stage_id: null,
			position: 0,
			confirmed_on: null,
		}),
		cleaned,
	);
});

test("a cap needs the pathway's period; a cap and an offset leave with the rolling reference", () => {
	const draft = criterionDraft(
		criterion({ reference_cap_plus: 1, reference_offset_days: 7 }),
	);
	assert.equal(
		criterionIssue(draft, { weekly: false, hasBaseline: false })?.field,
		"reference",
	);
	assert.equal(
		criterionIssue(draft, { weekly: false, hasBaseline: true }),
		null,
	);
	assert.equal(
		criterionIssue(
			{ ...draft, reference_offset_days: 200 },
			{ weekly: false, hasBaseline: true },
		)?.field,
		"reference_days",
	);
	const fixed = cleanCriterion({ ...draft, reference_days: null });
	assert.equal(fixed.reference_cap_plus, null);
	assert.equal(fixed.reference_offset_days, null);
});

test("an episode left with no watch rule to read is a problem of its stage", () => {
	const rule = criterionDraft(HIGH);
	const doc: PathwayDocument = {
		name: "Parcours A",
		note: null,
		baseline_from: null,
		baseline_to: null,
		stages: [
			{
				id: "s1",
				name: "Étape 1",
				expected_days: null,
				note: null,
				program_day_ids: [],
				groups: [],
				criteria: [criterionDraft(episode({ indicator_id: null }))],
			},
		],
		watch: [rule],
	};
	assert.deepEqual(episodeIssues(doc), []);
	const without = { ...doc, watch: [] };
	assert.equal(episodeIssues(without).length, 1);
	assert.deepEqual(
		pathwayIssues(without).map((issue) => issue.field),
		["stage:s1"],
	);
	// With its yes / no indicator, it still reads something
	const withIndicator: PathwayDocument = {
		...without,
		stages: [
			{
				...without.stages[0],
				criteria: [criterionDraft(episode({}))],
			},
		],
	};
	assert.deepEqual(episodeIssues(withIndicator), []);
});

// Import and export ------------------------------------------------------------------------------

const NOW = "2026-06-30T10:00:00.000Z";

const EPISODE_FILE = {
	format: "hero-app.pathway",
	version: 1,
	indicators: [
		{ name: "Indicateur A", type: "scale", min: 0, max: 10 },
		{ name: "Indicateur B", type: "yes_no" },
	],
	pathways: [
		{
			name: "Parcours exemple",
			baseline: { from: "2026-05-01", to: "2026-05-14" },
			stages: [
				{
					name: "Étape 1",
					criteria: [
						{
							kind: "episode",
							rules: ["Hausse A"],
							indicator: "Indicateur B",
							aggregate: "matching_days",
							window_days: 14,
							count_max: 0,
							min_entries: 10,
						},
					],
					watch: [
						{
							kind: "episode",
							rules: ["Hausse A", "Hausse B"],
							aggregate: "consecutive_days",
							window_days: 28,
							count_min: 4,
							min_entries: 3,
							label: "Épisode long",
							action: "retreat",
						},
					],
				},
			],
			watch: [
				{
					kind: "indicator",
					indicator: "Indicateur A",
					aggregate: "consecutive_days",
					comparator: "gte",
					threshold: 2,
					reference: "baseline",
					reference_days: 14,
					reference_offset_days: 7,
					reference_cap: { baseline_plus: 1 },
					window_days: 28,
					count_min: 2,
					min_entries: 2,
					label: "Hausse A",
					action: "alert",
				},
				{
					kind: "indicator",
					indicator: "Indicateur A",
					aggregate: "average",
					comparator: "gte",
					threshold: 6,
					window_days: 7,
					min_entries: 3,
					label: "Hausse B",
					action: "alert",
				},
				{
					kind: "episode",
					rules: ["Hausse A"],
					indicator: "Indicateur B",
					aggregate: "starts",
					window_days: 28,
					count_min: 3,
					min_entries: 7,
					label: "Épisodes fréquents",
					action: "alert",
				},
			],
		},
	],
};

function ids() {
	let n = 0;
	return () => `id-${(n += 1)}`;
}

const emptyContext = (): ImportContext => ({
	userId: "user-1",
	indicators: [],
	movements: [],
	programs: [],
	pathways: [],
});

function parsed(file: unknown): ImportDocument {
	const result = parseImport(JSON.stringify(file));
	if (!result.ok) assert.fail(result.errors.map(errorText).join("\n"));
	return result.document;
}

function planned(result: PlanResult) {
	if (!result.ok) assert.fail(result.errors.map(errorText).join("\n"));
	return result;
}

type FakePathway = ExistingPathway & PathwayForExport;

// What save_pathway and the indicator writes leave for a pathway file, as a context to import into
function apply(ctx: ImportContext, steps: ImportStep[]): ImportContext {
	const next = structuredClone(ctx);
	for (const step of steps) {
		if (step.kind === "indicator") {
			next.indicators.push({ ...step.row } as Indicator);
		}
		if (step.kind !== "pathway") continue;
		const row = (c: CriterionDraft, stageId: string | null, position: number) =>
			({ ...c, stage_id: stageId, position, confirmed_on: null }) as Criterion;
		const saved: FakePathway = {
			id: step.id,
			name: step.document.name,
			note: step.document.note,
			position: next.pathways.length,
			archived_at: null,
			baseline_from: step.document.baseline_from,
			baseline_to: step.document.baseline_to,
			stages: step.document.stages.map((stage, i) => ({
				id: stage.id,
				position: i + 1,
				name: stage.name,
				expected_days: stage.expected_days,
				note: stage.note,
				day_ids: [...stage.program_day_ids],
			})),
			groups: [],
			criteria: [
				...step.document.stages.flatMap((stage) =>
					stage.criteria.map((c, i) => row(c, stage.id, i + 1)),
				),
				...step.document.watch.map((c, i) => row(c, null, i + 1)),
			],
			transitions: [],
		};
		next.pathways = [
			...next.pathways.filter((pathway) => pathway.id !== step.id),
			saved,
		];
	}
	return next;
}

test("episodes, an offset and a cap are imported, read back, and imported again unchanged", () => {
	const first = planned(
		planImport(parsed(EPISODE_FILE), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	const step = first.steps.find((item) => item.kind === "pathway");
	assert.ok(step?.kind === "pathway");
	const [high, highB, starts] = step.document.watch;
	assert.equal(high.reference_offset_days, 7);
	assert.equal(high.reference_cap_plus, 1);
	assert.deepEqual(starts.episode_rule_ids, [high.id]);
	assert.ok(starts.indicator_id);
	const [criterion] = step.document.stages[0].criteria;
	assert.equal(criterion.kind, "episode");
	assert.deepEqual(criterion.episode_rule_ids, [high.id]);
	const long = step.document.stages[0].criteria.find((c) => c.role === "watch");
	assert.deepEqual(long?.episode_rule_ids, [high.id, highB.id]);

	const account = apply(emptyContext(), first.steps);
	const exported = exportPathways(account.pathways as FakePathway[], {
		indicators: new Map(account.indicators.map((i) => [i.id, i.name])),
		days: new Map(),
	});
	assert.deepEqual(exported, EPISODE_FILE.pathways);

	const again = planned(
		planImport(parsed(EPISODE_FILE), account, {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	assert.deepEqual(again.summary.pathways.unchanged, ["Parcours exemple"]);
});

function planErrors(change: (file: typeof EPISODE_FILE) => void): string[] {
	const file = structuredClone(EPISODE_FILE);
	change(file);
	const result = parseImport(JSON.stringify(file));
	if (!result.ok) return result.errors.map(errorText);
	const plan = planImport(result.document, emptyContext(), {
		today: TODAY,
		now: NOW,
		newId: ids(),
	});
	return plan.ok ? [] : plan.errors.map(errorText);
}

test("the rules of an episode are found by their label among the pathway's watch rules", () => {
	const at = "pathways[0].stages[0].criteria[0].rules[0]";
	const rules = (file: typeof EPISODE_FILE) =>
		file.pathways[0].stages[0].criteria[0] as { rules: string[] };
	assert.deepEqual(
		planErrors((file) => {
			rules(file).rules = ["Hausse C"];
		}),
		[
			`${at} : aucun point de vigilance « Hausse C » dans ce parcours : un épisode lit un point de vigilance par son « label »`,
		],
	);
	assert.deepEqual(
		planErrors((file) => {
			file.pathways[0].watch[1].label = "Hausse A";
		}),
		[
			`${at} : plusieurs points de vigilance s’appellent « Hausse A » : donne-leur des « label » différents`,
			"pathways[0].stages[0].watch[0].rules[0] : plusieurs points de vigilance s’appellent « Hausse A » : donne-leur des « label » différents",
			"pathways[0].stages[0].watch[0].rules[1] : aucun point de vigilance « Hausse B » dans ce parcours : un épisode lit un point de vigilance par son « label »",
			"pathways[0].watch[2].rules[0] : plusieurs points de vigilance s’appellent « Hausse A » : donne-leur des « label » différents",
		],
	);
	assert.deepEqual(
		planErrors((file) => {
			rules(file).rules = ["Épisodes fréquents"];
		}),
		[
			`${at} : « Épisodes fréquents » ne lit pas un indicateur : un épisode ne peut pas le lire`,
		],
	);
});

test("the keys of an episode, an offset and a cap are checked", () => {
	assert.deepEqual(
		planErrors((file) => {
			(
				file.pathways[0].stages[0].criteria[0] as { indicator: string }
			).indicator = "Indicateur A";
		}),
		[
			"pathways[0].stages[0].criteria[0].indicator : un épisode se lit sur un indicateur oui / non",
		],
	);
	assert.deepEqual(
		planErrors((file) => {
			delete (file.pathways[0].watch[2] as { count_min?: number }).count_min;
		}),
		[
			"pathways[0].watch[2].count_min : indique combien d’épisodes (« count_min »)",
		],
	);
	assert.deepEqual(
		planErrors((file) => {
			const rule = file.pathways[0].watch[0] as Record<string, unknown>;
			delete rule.reference_days;
			delete rule.reference;
		}),
		[
			"pathways[0].watch[0] : « reference_offset_days » et « reference_cap » ne servent qu’avec « reference_days »",
		],
	);
	assert.deepEqual(
		planErrors((file) => {
			delete (file.pathways[0] as { baseline?: unknown }).baseline;
		}),
		[
			"pathways[0].watch[0] : Le plafond se lit sur la période de référence : ce parcours n’en a pas.",
		],
	);
	// An unknown key in a cap is refused
	assert.notDeepEqual(
		planErrors((file) => {
			(file.pathways[0].watch[0] as { reference_cap: unknown }).reference_cap =
				{
					baseline_plus: 1,
					other: 2,
				};
		}),
		[],
	);
});
