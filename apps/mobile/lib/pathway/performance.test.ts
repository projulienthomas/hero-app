// Performance criteria and the baseline compared in percent (ADR-0004): facts read from logged sets on
// their local day, the best session of the window, the sentences, the editor's checks. Every moment is
// built from local clock times: the tests mean the same thing in UTC, Paris and Auckland.
import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays } from "../journal/dates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import {
	bestPerformance,
	evaluateCriterion,
	evaluateStage,
	ruleOnly,
	type EvalContext,
} from "./criteria.ts";
import {
	cleanCriterion,
	criterionDraft,
	criterionIssue,
	newCriterion,
} from "./document.ts";
import { criterionFromTexts } from "./editor-checks.ts";
import {
	durationText,
	percentThreshold,
	performanceText,
	ruleText,
} from "./explain.ts";
import {
	performanceFacts,
	type Criterion,
	type PerformanceFact,
	type PerformanceRow,
} from "./model.ts";
import { criterionMovements, performanceMovementIds } from "./overview.ts";

const local = (year: number, month: number, day: number, hour = 12) =>
	new Date(year, month - 1, day, hour, 0);

type SetShape = { reps?: number; weight?: number; seconds?: number };

let created = 0;
function exercise(
	movementId: string,
	at: Date | null,
	sets: SetShape[],
	options: {
		recordedAt?: Date;
		side?: "left" | "right" | null;
		session?: string;
	} = {},
): PerformanceRow {
	created += 1;
	return {
		movement_id: movementId,
		session_id: at ? (options.session ?? `s${created}`) : null,
		created_at: (options.recordedAt ?? at ?? local(2026, 6, 1)).toISOString(),
		sessions: at ? { date_session: at.toISOString() } : null,
		logged_sets: sets.map((set, i) => ({
			set_order: i + 1,
			kind: "working",
			side: options.side ?? null,
			reps: set.reps ?? 0,
			weight: set.weight ?? 0,
			duration_seconds: set.seconds ?? null,
		})),
	};
}

const reps = (count: number, weight = 0): SetShape => ({ reps: count, weight });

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

// "3 × 20 at 0.5 kg or more, in one session"
const threeByTwenty = criterion({
	id: "p1",
	kind: "performance",
	movement_id: "m1",
	perf_metric: "reps",
	perf_sets: 3,
	perf_reps: 20,
	perf_weight: 0.5,
});

const indicatorA: Indicator = {
	id: "a",
	name: "Indicateur A",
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
};

function context(
	performances: PerformanceFact[],
	overrides: Partial<EvalContext> = {},
): EvalContext {
	return {
		today: "2026-06-30",
		enteredOn: "2026-06-01",
		indicators: [indicatorA],
		entries: [],
		sessions: [],
		days: [],
		stageDayIds: [],
		baseline: null,
		performances,
		movements: [{ id: "m1", name: "Exercice B" }],
		...overrides,
	};
}

test("a logged exercise is a fact on the local day of its session, working sets only", () => {
	const [late, early, alone] = performanceFacts([
		// Late in the evening and just after midnight: the local day, never the UTC one
		exercise("m1", local(2026, 6, 28, 23), [reps(20)]),
		exercise("m1", local(2026, 6, 29, 0), [reps(18)]),
		// Without a session: the day it was recorded
		exercise("m1", null, [reps(12)], { recordedAt: local(2026, 6, 27, 7) }),
	]);
	assert.equal(late.day, "2026-06-28");
	assert.equal(early.day, "2026-06-29");
	assert.equal(alone.day, "2026-06-27");

	const row = exercise("m1", local(2026, 6, 28), [reps(10), reps(9)]);
	row.logged_sets.unshift({
		set_order: 0,
		kind: "warmup",
		side: null,
		reps: 15,
		weight: 0,
		duration_seconds: null,
	});
	assert.deepEqual(
		performanceFacts([row])[0].sets.map((set) => set.reps),
		[10, 9],
	);

	// A unilateral set counts once, by its left side; the right side only when it is all there is
	const both = exercise("m1", local(2026, 6, 28), [reps(10)], { side: "left" });
	both.logged_sets.push({ ...both.logged_sets[0], side: "right", reps: 7 });
	assert.deepEqual(
		performanceFacts([both])[0].sets.map((set) => set.reps),
		[10],
	);
	const right = exercise("m1", local(2026, 6, 28), [reps(8)], {
		side: "right",
	});
	assert.deepEqual(
		performanceFacts([right])[0].sets.map((set) => set.reps),
		[8],
	);
});

test("a performance stays within its slot's tolerance only when every exercise of it does", () => {
	const tolerance = { pain_max: 3 };
	const at = local(2026, 6, 28);
	const plain = exercise("m1", at, [reps(10)]);
	const within = {
		...exercise("m1", at, [reps(10)]),
		feel: { pain: 2 },
		slot: { tolerance },
	};
	const past = {
		...exercise("m1", at, [reps(10)]),
		feel: { pain: 5 },
		slot: { tolerance },
	};
	const unnoted = { ...exercise("m1", at, [reps(10)]), slot: { tolerance } };
	const facts = performanceFacts([plain, within, past, unnoted]);
	assert.deepEqual(
		facts.map((fact) => fact.withinTolerance),
		[true, true, false, false],
	);
	// Two exercises of one movement in one session: one past the tolerance is enough
	const [merged] = performanceFacts([
		{ ...within, session_id: "same" },
		{ ...past, session_id: "same" },
	]);
	assert.equal(merged.withinTolerance, false);
	assert.equal(merged.sets.length, 2);
});

test("reps: met once one session holds every set at the target, with the load asked", () => {
	const short = performanceFacts([
		exercise("m1", local(2026, 6, 20), [
			reps(18, 0.5),
			reps(19, 0.5),
			reps(18, 0.5),
		]),
	]);
	const notYet = evaluateCriterion(threeByTwenty, context(short));
	assert.equal(notYet.status, "not_met");
	assert.equal(notYet.value, 18);
	assert.equal(notYet.text, "Actuel : 3×18 sur 3×20");
	assert.ok(notYet.progress !== null && notYet.progress < 1);

	// Two sessions of two sets each never make three sets in one session
	const split = performanceFacts([
		exercise("m1", local(2026, 6, 21), [reps(20, 0.5), reps(20, 0.5)]),
		exercise("m1", local(2026, 6, 22), [reps(20, 0.5), reps(20, 0.5)]),
	]);
	const twoSets = evaluateCriterion(threeByTwenty, context(split));
	assert.equal(twoSets.status, "not_met");
	assert.equal(twoSets.text, "Actuel : 2×20 sur 3×20");

	const done = performanceFacts([
		exercise("m1", local(2026, 6, 25), [
			reps(20, 0.5),
			reps(22, 0.5),
			reps(20, 1),
			reps(12, 0.5),
		]),
	]);
	const met = evaluateCriterion(threeByTwenty, context(done));
	assert.equal(met.status, "met");
	assert.equal(met.progress, 1);
	assert.equal(met.text, "Actuel : 3×20 sur 3×20");

	// Sets below the load asked do not count
	const light = performanceFacts([
		exercise("m1", local(2026, 6, 25), [reps(25), reps(25), reps(25)]),
	]);
	const result = evaluateCriterion(threeByTwenty, context(light));
	assert.equal(result.status, "not_met");
	assert.equal(
		result.text,
		"Actuel : aucune série à 0,5 kg ou plus (3×20 requis)",
	);
});

test("performance: nothing logged is insufficient data, never a failure", () => {
	const none = evaluateCriterion(threeByTwenty, context([]));
	assert.equal(none.status, "insufficient_data");
	assert.equal(none.text, "Aucune série enregistrée pour l’instant");
	// Another movement does not count
	const other = performanceFacts([
		exercise("m2", local(2026, 6, 25), [reps(20, 1), reps(20, 1), reps(20, 1)]),
	]);
	assert.equal(
		evaluateCriterion(threeByTwenty, context(other)).status,
		"insufficient_data",
	);
});

test("performance: the window ends today and never reaches before the stage", () => {
	const facts = performanceFacts([
		exercise("m1", local(2026, 5, 31), [reps(20, 1), reps(20, 1), reps(20, 1)]),
		exercise("m1", local(2026, 6, 10), [reps(20, 1), reps(20, 1), reps(20, 1)]),
	]);
	// Since the stage began: the session of June 10 counts, the one before the stage never does
	assert.equal(evaluateCriterion(threeByTwenty, context(facts)).status, "met");
	assert.equal(
		evaluateCriterion(
			threeByTwenty,
			context(facts, { enteredOn: "2026-06-11" }),
		).status,
		"insufficient_data",
	);
	// Over the last 14 days only
	assert.equal(
		evaluateCriterion({ ...threeByTwenty, window_days: 14 }, context(facts))
			.status,
		"insufficient_data",
	);
	assert.equal(
		evaluateCriterion({ ...threeByTwenty, window_days: 21 }, context(facts))
			.status,
		"met",
	);
	// A session logged at night on the last day of the window counts in every time zone
	const lateNight = performanceFacts([
		exercise("m1", local(2026, 6, 30, 23), [
			reps(20, 1),
			reps(20, 1),
			reps(20, 1),
		]),
	]);
	assert.equal(
		evaluateCriterion({ ...threeByTwenty, window_days: 1 }, context(lateNight))
			.status,
		"met",
	);
});

test("duration and weight targets", () => {
	const hold = criterion({
		id: "p2",
		kind: "performance",
		movement_id: "m1",
		perf_metric: "duration",
		perf_sets: 1,
		perf_duration_seconds: 60,
	});
	const held = performanceFacts([
		exercise("m1", local(2026, 6, 20), [{ seconds: 30 }, { seconds: 45 }]),
	]);
	const partial = evaluateCriterion(hold, context(held));
	assert.equal(partial.status, "not_met");
	assert.equal(partial.text, "Actuel : 45 s sur 1 min");
	assert.equal(partial.progress, 0.75);
	const twice = evaluateCriterion(
		{ ...hold, perf_sets: 2, perf_duration_seconds: 40 },
		context(held),
	);
	assert.equal(twice.text, "Actuel : 2×30 s sur 2×40 s");

	const heavy = criterion({
		id: "p3",
		kind: "performance",
		movement_id: "m1",
		perf_metric: "weight",
		perf_sets: 1,
		perf_weight: 50,
		perf_reps: 5,
	});
	const lifted = performanceFacts([
		// 55 kg for 3 reps is not 5 reps: the best set that counts is 45 kg
		exercise("m1", local(2026, 6, 20), [reps(5, 45), reps(3, 55)]),
	]);
	const result = evaluateCriterion(heavy, context(lifted));
	assert.equal(result.status, "not_met");
	assert.equal(result.text, "Actuel : 45 kg sur 50 kg");
	assert.equal(
		evaluateCriterion({ ...heavy, perf_reps: null }, context(lifted)).status,
		"met",
	);
});

test("the best of the window: most sets that count, then the most the last of them reached", () => {
	const best = bestPerformance(
		threeByTwenty,
		performanceFacts([
			exercise("m1", local(2026, 6, 20), [reps(25, 1), reps(25, 1)]),
			exercise("m1", local(2026, 6, 21), [
				reps(15, 1),
				reps(17, 1),
				reps(16, 1),
			]),
			exercise("m1", local(2026, 6, 22), [
				reps(14, 1),
				reps(16, 1),
				reps(30, 1),
			]),
		]),
	);
	assert.deepEqual(best, { sets: 3, value: 15 });
	assert.equal(bestPerformance(threeByTwenty, []), null);
});

test("performance sentences: the rule and where it stands, without judgement", () => {
	const names = {
		indicator: null,
		dayName: null,
		movementName: "Exercice B",
	};
	assert.equal(
		ruleText(threeByTwenty, names),
		"« Exercice B » : 3 séries d’au moins 20 répétitions, à 0,5 kg ou plus, dans une même séance, depuis le début de l’étape",
	);
	assert.equal(
		ruleText(
			criterion({
				id: "x",
				kind: "performance",
				perf_metric: "duration",
				perf_sets: 1,
				perf_duration_seconds: 90,
				window_days: 14,
			}),
			names,
		),
		"« Exercice B » : une série d’au moins 1 min 30 s, sur 14 jours",
	);
	assert.equal(
		ruleText(
			criterion({
				id: "x",
				kind: "performance",
				perf_metric: "weight",
				perf_sets: 1,
				perf_weight: 42.5,
				perf_reps: 5,
			}),
			names,
		),
		"« Exercice B » : une série à 42,5 kg ou plus, d’au moins 5 répétitions, depuis le début de l’étape",
	);
	assert.equal(
		performanceText(
			criterion({
				id: "x",
				kind: "performance",
				perf_metric: "reps",
				perf_sets: 1,
				perf_reps: 10,
			}),
			{ sets: 1, value: 8 },
		),
		"Actuel : 8 sur 10 répétitions",
	);
	assert.equal(durationText(45), "45 s");
	assert.equal(durationText(60), "1 min");
	assert.equal(durationText(125), "2 min 5 s");
	// A stage that is not current: the rule with the movement's name, nothing evaluated
	assert.match(
		ruleOnly(threeByTwenty, {
			indicators: [],
			days: [],
			movements: [{ id: "m1", name: "Exercice B" }],
		}).rule,
		/^« Exercice B »/,
	);
});

test("a performance criterion counts toward passing the stage", () => {
	const facts = performanceFacts([
		exercise("m1", local(2026, 6, 25), [reps(20, 1), reps(20, 1), reps(20, 1)]),
	]);
	const minDays = criterion({ id: "d", kind: "min_days", count_min: 7 });
	const stage = evaluateStage(
		"e1",
		[threeByTwenty, minDays],
		[],
		context(facts),
	);
	assert.equal(stage.met, 2);
	assert.equal(stage.passable, true);
	const before = evaluateStage("e1", [threeByTwenty, minDays], [], context([]));
	assert.equal(before.met, 1);
	assert.equal(before.passable, false);
	assert.deepEqual(before.pending, []);
});

test("the movements performance criteria read, with their names", () => {
	const named = {
		...threeByTwenty,
		movement: { name: "Exercice B" },
	};
	assert.deepEqual(
		criterionMovements([named, criterion({ id: "m", kind: "manual" })]),
		[{ id: "m1", name: "Exercice B" }],
	);
	const pathway = (archived: string | null, movementId: string) => ({
		id: movementId,
		name: "Parcours A",
		archived_at: archived,
		baseline_from: null,
		baseline_to: null,
		stages: [],
		groups: [],
		criteria: [{ ...threeByTwenty, movement_id: movementId }],
		transitions: [],
	});
	assert.deepEqual(
		performanceMovementIds([
			pathway(null, "m2"),
			pathway(null, "m1"),
			pathway(null, "m1"),
			pathway("2026-06-01", "m3"),
		]),
		["m1", "m2"],
	);
});

test("baseline in percent: the difference over the baseline's average", () => {
	const valued = (id: string, day: string, value: number): Entry => ({
		indicator_id: id,
		entry_date: day,
		value_number: value,
		value_text: null,
	});
	const series = (to: string, values: number[]) =>
		values.map((value, i) =>
			valued("a", addDays(to, i - values.length + 1), value),
		);
	const rule = criterion({
		id: "b1",
		kind: "indicator",
		indicator_id: "a",
		aggregate: "average",
		comparator: "lte",
		threshold: -30,
		reference: "baseline",
		reference_mode: "percent",
		window_days: 7,
		min_entries: 5,
	});
	const ctx = context([], {
		entries: [
			...series("2026-05-14", [6, 6, 6, 6, 6, 6, 6]),
			...series("2026-06-30", [4, 4, 4, 4, 4, 4, 4]),
		],
		baseline: { from: "2026-05-08", to: "2026-05-14" },
	});
	const met = evaluateCriterion(rule, ctx);
	assert.equal(met.status, "met");
	assert.ok(Math.abs((met.value ?? 0) + 33.333) < 0.01);
	assert.equal(
		met.text,
		"Écart avec la référence : -33,3 % (-30 % ou moins requis)",
	);
	assert.equal(
		evaluateCriterion({ ...rule, threshold: -40 }, ctx).status,
		"not_met",
	);
	// The same rule in absolute reads the difference in the indicator's unit, as before
	assert.equal(
		evaluateCriterion(
			{ ...rule, reference_mode: "absolute", threshold: -1 },
			ctx,
		).value,
		-2,
	);
	assert.equal(
		ruleText(rule, { indicator: indicatorA, dayName: null }),
		"Moyenne de « Indicateur A » sur 7 jours : écart avec la référence de -30 % ou moins",
	);
	assert.equal(percentThreshold("gte", 10), "+10 % ou plus");
	// A baseline averaging zero has no percentage
	const zero = context([], {
		entries: [
			...series("2026-05-14", [0, 0, 0]),
			...series("2026-06-30", [4, 4, 4, 4, 4]),
		],
		baseline: { from: "2026-05-08", to: "2026-05-14" },
	});
	const none = evaluateCriterion(rule, zero);
	assert.equal(none.status, "insufficient_data");
	assert.equal(none.text, "Référence à 0 : pas de pourcentage possible");
});

test("the editor: a performance criterion's checks, mirroring the database", () => {
	const options = { weekly: false, hasBaseline: false };
	const fresh = newCriterion("x", "performance", "advance");
	assert.equal(criterionIssue(fresh, options)?.field, "movement_id");
	const rule = { ...fresh, movement_id: "m1" };
	assert.equal(criterionIssue(rule, options), null);
	assert.equal(
		criterionIssue({ ...rule, perf_sets: 0 }, options)?.field,
		"perf_sets",
	);
	assert.equal(
		criterionIssue({ ...rule, perf_reps: null }, options)?.field,
		"perf_target",
	);
	assert.equal(
		criterionIssue({ ...rule, perf_weight: -1 }, options)?.field,
		"perf_condition",
	);
	assert.equal(
		criterionIssue({ ...rule, window_days: 200 }, options)?.field,
		"window_days",
	);
	assert.equal(
		criterionIssue({ ...rule, role: "watch", watch_action: "alert" }, options)
			?.field,
		"kind",
	);
	assert.equal(
		criterionIssue(
			cleanCriterion({
				...rule,
				perf_metric: "duration",
				perf_duration_seconds: 60,
			}),
			options,
		),
		null,
	);

	// Switching to a duration drops the reps; switching kind drops every performance column
	const asDuration = cleanCriterion({
		...rule,
		perf_metric: "duration",
		perf_duration_seconds: 30,
	});
	assert.equal(asDuration.perf_reps, null);
	assert.equal(asDuration.perf_duration_seconds, 30);
	const asManual = cleanCriterion({
		...rule,
		kind: "manual",
		label: "Point A",
	});
	assert.equal(asManual.movement_id, null);
	assert.equal(asManual.perf_metric, null);
	assert.equal(asManual.perf_sets, null);

	// The numbers as typed: a target that does not parse is shown at the target
	const texts = {
		threshold: "",
		window_days: "",
		min_entries: "",
		count_min: "",
		count_max: "",
	};
	const read = criterionFromTexts(rule, {
		...texts,
		perf_sets: "3",
		perf_reps: "20",
		perf_weight: "0,5",
		perf_duration_seconds: "",
	});
	assert.ok(!("message" in read));
	assert.equal(read.perf_weight, 0.5);
	const bad = criterionFromTexts(rule, { ...texts, perf_reps: "vingt" });
	assert.ok("message" in bad);
	assert.equal(bad.field, "perf_target");

	// A row read before the columns existed is an absolute, non-performance criterion
	const old = criterionDraft(
		criterion({ id: "o", kind: "min_days", count_min: 3 }),
	);
	assert.equal(old.reference_mode, "absolute");
	assert.equal(old.movement_id, null);
	// Switching away from the baseline goes back to absolute
	assert.equal(
		cleanCriterion({
			...newCriterion("i", "indicator", "advance"),
			reference_mode: "percent",
		}).reference_mode,
		"absolute",
	);
});

test("two logged exercises of one movement in one session read as one performance", () => {
	const facts = performanceFacts([
		exercise("m1", local(2026, 6, 20), [reps(20, 0.5), reps(20, 0.5)], {
			session: "s-a",
		}),
		exercise("m1", local(2026, 6, 20), [reps(21, 0.5)], { session: "s-a" }),
	]);
	assert.equal(facts.length, 1);
	assert.equal(evaluateCriterion(threeByTwenty, context(facts)).status, "met");
});

test("weight: a timed set counts, and a load of 0 kg is a load", () => {
	const heavy = criterion({
		id: "w1",
		kind: "performance",
		movement_id: "m1",
		perf_metric: "weight",
		perf_sets: 2,
		perf_weight: 10,
	});
	const timed = performanceFacts([
		exercise("m1", local(2026, 6, 20), [
			{ seconds: 30, weight: 10 },
			{ seconds: 30, weight: 12 },
		]),
	]);
	assert.equal(evaluateCriterion(heavy, context(timed)).status, "met");
	const bare = performanceFacts([
		exercise("m1", local(2026, 6, 20), [reps(5), reps(5)]),
	]);
	assert.equal(
		evaluateCriterion({ ...heavy, perf_weight: 0 }, context(bare)).status,
		"met",
	);
});

test("baseline: a difference exactly at the threshold meets it, in % and in the unit", () => {
	const valued = (day: string, value: number): Entry => ({
		indicator_id: "a",
		entry_date: day,
		value_number: value,
		value_text: null,
	});
	const rule = criterion({
		id: "b2",
		kind: "indicator",
		indicator_id: "a",
		aggregate: "average",
		comparator: "gte",
		threshold: 20,
		reference: "baseline",
		reference_mode: "percent",
		window_days: 7,
		min_entries: 1,
	});
	const ctx = context([], {
		entries: [valued("2026-05-10", 1), valued("2026-06-30", 1.2)],
		baseline: { from: "2026-05-08", to: "2026-05-14" },
	});
	assert.equal(evaluateCriterion(rule, ctx).status, "met");
	assert.equal(
		evaluateCriterion({ ...rule, comparator: "lte" }, ctx).status,
		"met",
	);
	assert.equal(
		evaluateCriterion(
			{ ...rule, reference_mode: "absolute", threshold: 0.2 },
			ctx,
		).status,
		"met",
	);
});

test("one side per performance: a side split over two exercises of a session is not two sides", () => {
	const facts = performanceFacts([
		exercise("m1", local(2026, 6, 20), [reps(20), reps(20)], {
			session: "s-b",
			side: "left",
		}),
		exercise("m1", local(2026, 6, 20), [reps(20), reps(20)], {
			session: "s-b",
			side: "right",
		}),
	]);
	assert.equal(facts[0].sets.length, 2);
	const rule = { ...threeByTwenty, perf_weight: null };
	assert.equal(evaluateCriterion(rule, context(facts)).status, "not_met");
});

test("baseline: a percentage at a threshold written with many decimals meets it", () => {
	const valued = (day: string, value: number): Entry => ({
		indicator_id: "a",
		entry_date: day,
		value_number: value,
		value_text: null,
	});
	const rule = criterion({
		id: "b3",
		kind: "indicator",
		indicator_id: "a",
		aggregate: "average",
		comparator: "gte",
		threshold: 100 / 3,
		reference: "baseline",
		reference_mode: "percent",
		window_days: 7,
		min_entries: 1,
	});
	const ctx = context([], {
		entries: [valued("2026-05-10", 3), valued("2026-06-30", 4)],
		baseline: { from: "2026-05-08", to: "2026-05-14" },
	});
	assert.equal(evaluateCriterion(rule, ctx).status, "met");
	assert.equal(
		evaluateCriterion({ ...rule, threshold: 33.34 }, ctx).status,
		"not_met",
	);
});

test("a variant done for a slot of the criterion's movement counts; a variant's own criterion does not count the slot", () => {
	const variant = {
		...exercise("m2", local(2026, 6, 20), [
			reps(20, 1),
			reps(20, 1),
			reps(20, 1),
		]),
		slot: { movement_id: "m1" },
	};
	const own = {
		...exercise("m1", local(2026, 6, 21), [reps(5, 1)]),
		slot: { movement_id: "m1" },
	};
	const facts = performanceFacts([variant, own]);
	assert.equal(facts[0].slotMovementId, "m1");
	// Its own movement: no slotMovementId
	assert.equal("slotMovementId" in facts[1], false);
	assert.equal(evaluateCriterion(threeByTwenty, context(facts)).status, "met");
	const onVariant = { ...threeByTwenty, id: "p2", movement_id: "m3" };
	const another = {
		...exercise("m1", local(2026, 6, 22), [
			reps(20, 1),
			reps(20, 1),
			reps(20, 1),
		]),
		slot: { movement_id: "m3" },
	};
	// m1 done for a slot of m3 counts for m3; m2 done for m1's slot never counts for m3
	assert.equal(
		evaluateCriterion(onVariant, context(performanceFacts([variant, another])))
			.status,
		"met",
	);
	assert.equal(
		evaluateCriterion(onVariant, context(performanceFacts([variant]))).status,
		"insufficient_data",
	);
});
