import assert from "node:assert/strict";
import { test } from "node:test";

import type { ActiveDay } from "../pathway/model.ts";
import { pathwayState, timeline } from "../pathway/position.ts";
import { slotDoseLine } from "../program/dose-text.ts";
import {
	conditionCount,
	conditionsText,
	dayCadenceText,
	dayNameInStage,
	headlineGoal,
	lengthText,
	namesText,
	outsideDays,
	placeText,
	stagePlaceText,
	stageTimeText,
	stageWords,
	toNextText,
	totalLengthText,
	weekOf,
} from "./plan-tab.ts";

const TODAY = "2026-12-14";

const stage = (id: string, name: string, expected_days: number | null) => ({
	id,
	name,
	position: Number(id.slice(1)),
	expected_days,
});
const PHASES = [
	stage("s1", "Phase 1 : reprise", 28),
	stage("s2", "Phase 2 : volume", 31),
	stage("s3", "Phase 3", null),
];
const move = (id: string, from: string | null, to: string, day: string) => ({
	id,
	from_stage_id: from,
	to_stage_id: to,
	to_stage_name: null,
	kind: from ? ("advance" as const) : ("start" as const),
	effective_on: day,
	created_at: `${day}T08:00:00Z`,
});

const day = (id: string, extra: Partial<ActiveDay> = {}): ActiveDay => ({
	id,
	name: `Jour ${id}`,
	programId: "p1",
	programName: "Programme A",
	cadence: "free",
	count: null,
	minGapHours: null,
	activeSince: null,
	...extra,
});

test("stageWords: « phase » only when every stage is named so", () => {
	assert.equal(stageWords(PHASES).title, "Phase");
	assert.equal(stageWords([...PHASES, stage("s4", "Fin", 7)]).title, "Étape");
	assert.equal(stageWords([]).of, "d’étape");
});

test("weekOf: seven days a week, from 1", () => {
	assert.deepEqual([1, 7, 8, 14, 15].map(weekOf), [1, 1, 2, 2, 3]);
});

test("placeText: the stage among all, and the week in it", () => {
	const at = (transitions: ReturnType<typeof move>[]) =>
		placeText(PHASES, pathwayState("w", PHASES, transitions, TODAY));
	assert.equal(at([]), "Pas encore commencé");
	assert.equal(
		at([move("t1", null, "s1", "2026-12-06")]),
		"Phase 1 sur 3 · semaine 2",
	);
	// A start dated in the future has not happened
	assert.equal(
		at([move("t1", null, "s1", "2026-12-20")]),
		"Pas encore commencé",
	);
	assert.equal(
		at([move("t1", null, "gone", "2026-12-14")]),
		"Phase supprimée · semaine 1",
	);
	assert.equal(
		placeText(PHASES, { status: "finished", stageId: null, daysInStage: null }),
		"Terminé",
	);
	assert.equal(stagePlaceText(PHASES, "s3"), "Phase 3 sur 3");
	assert.equal(stagePlaceText(PHASES, null), null);
});

test("lengthText and totalLengthText: weeks from two weeks on", () => {
	assert.equal(lengthText(1), "1 jour");
	assert.equal(lengthText(10), "10 jours");
	assert.equal(lengthText(31), "4 semaines");
	assert.equal(totalLengthText(PHASES), null);
	assert.equal(
		totalLengthText(PHASES.slice(0, 2)),
		"Environ 8 semaines en tout",
	);
	assert.equal(totalLengthText([]), null);
});

test("stageTimeText: past, current and upcoming stages", () => {
	const transitions = [
		move("t1", null, "s1", "2026-11-01"),
		move("t2", "s1", "s2", "2026-12-03"),
	];
	const state = pathwayState("w", PHASES, transitions, TODAY);
	assert.deepEqual(
		timeline(PHASES, transitions, TODAY).map((segment) =>
			stageTimeText(segment, state.daysInStage),
		),
		[
			"Faite en 5 semaines · 1er nov. → 3 déc.",
			"Semaine 2 · environ 4 semaines en tout",
			"Durée libre",
		],
	);
	assert.equal(
		stageTimeText(timeline(PHASES, [], TODAY)[0], null),
		"Environ 4 semaines",
	);
});

test("dayNameInStage: the stage repeated at the end of a name is dropped", () => {
	const name = "Phase 1 : reprise";
	assert.equal(dayNameInStage("Routine · phase 1", name), "Routine");
	assert.equal(dayNameInStage("Routine (phase 1)", name), "Routine");
	assert.equal(dayNameInStage("Haut - Phase 1", name), "Haut");
	// Another stage, or another number that starts the same: kept
	assert.equal(dayNameInStage("Routine · phase 2", name), "Routine · phase 2");
	assert.equal(
		dayNameInStage("Routine · phase 1", "Phase 12"),
		"Routine · phase 1",
	);
	assert.equal(dayNameInStage("Haut A", name), "Haut A");
	assert.equal(dayNameInStage("Demi-squat", name), "Demi-squat");
});

test("namesText: a few names, then how many more", () => {
	assert.equal(namesText([]), null);
	assert.equal(namesText(["A", "B", "A"]), "A, B");
	assert.equal(namesText(["A", "B", "C", "D"]), "A, B, C, D");
	assert.equal(namesText(["A", "B", "C", "D", "E"]), "A, B, C et 2 autres");
});

test("dayCadenceText", () => {
	assert.equal(
		dayCadenceText({ cadence: "per_day", count: 3, minGapHours: 2 }),
		"3 fois par jour, 2 h entre deux",
	);
	assert.equal(
		dayCadenceText({ cadence: "free", count: null, minGapHours: null }),
		"Quand tu veux",
	);
});

test("toNextText: one sentence, never a decision", () => {
	const text = (
		met: number,
		total: number,
		proposal: Parameters<typeof toNextText>[0]["proposal"] = null,
	) => toNextText({ met, total, proposal });
	assert.equal(text(0, 0), "Tu passes à la suite quand tu le décides.");
	assert.equal(text(0, 7), "0 condition sur 7 remplie.");
	assert.equal(text(2, 7), "2 conditions sur 7 remplies.");
	assert.equal(
		text(6, 7, { kind: "confirm_needed", pending: ["x"] }),
		"Il reste 1 point à confirmer toi-même.",
	);
	assert.equal(
		text(7, 7, { kind: "advance", toStageId: "s2", reasons: [] }),
		"Toutes les conditions sont remplies.",
	);
	// A watch rule that holds hides nothing of the count
	assert.equal(
		text(7, 7, { kind: "alert", reasons: ["x"] }),
		"7 conditions sur 7 remplies.",
	);
});

test("conditionCount: a group counts for one, watch rules and other stages for none", () => {
	const criterion = (
		stage_id: string | null,
		group_id: string | null = null,
		role: "advance" | "watch" = "advance",
	) => ({ stage_id, group_id, role });
	const groups = [
		{ id: "g1", stage_id: "s1" },
		{ id: "g2", stage_id: "s2" },
	];
	assert.equal(
		conditionCount(
			[
				criterion("s1"),
				criterion("s1", "g1"),
				criterion("s1", "g1"),
				criterion("s1", null, "watch"),
				criterion(null, null, "watch"),
				criterion("s2"),
			],
			groups,
			"s1",
		),
		2,
	);
	assert.equal(conditionsText(0), "Quand tu le décides");
	assert.equal(conditionsText(1), "1 condition, comptée quand tu y seras");
	assert.equal(conditionsText(7), "7 conditions, comptées quand tu y seras");
});

test("outsideDays: linked to no stage, with exercises, the regular ones first", () => {
	const days = [
		day("a"),
		day("b", { name: "Séance 1" }),
		day("c", { cadence: "per_day", count: 1 }),
		day("d"),
		day("e", { name: "Séance 1", programId: "p2", programName: "Programme B" }),
	];
	assert.deepEqual(
		outsideDays({
			days,
			stageDays: [{ stage_id: "s1", program_day_id: "a" }],
			exerciseCounts: new Map([
				["a", 2],
				["b", 1],
				["c", 3],
				["d", 0],
				["e", 1],
			]),
		}).map((row) => [row.day.id, row.label]),
		[
			["c", "Jour c"],
			["b", "Programme A · Séance 1"],
			["e", "Programme B · Séance 1"],
		],
	);
});

test("headlineGoal: the first long-term goal not reached, else the first", () => {
	const goal = (
		id: string,
		horizon: string,
		position: number,
		achieved: boolean,
	) => ({
		id,
		horizon,
		position,
		achieved_at: achieved ? "2026-12-01T00:00:00Z" : null,
		created_at: "2026-11-01T00:00:00Z",
	});
	assert.equal(
		headlineGoal([
			goal("short", "short", 0, false),
			goal("l1", "long", 0, true),
			goal("l2", "long", 1, false),
		])?.id,
		"l2",
	);
	assert.equal(headlineGoal([goal("l1", "long", 0, true)])?.id, "l1");
	assert.equal(headlineGoal([goal("m", "medium", 0, false)]), null);
});

test("a slot's dose as the sessions of a stage read it", () => {
	assert.equal(
		slotDoseLine(
			{
				set_prescriptions: [
					{ rep_min: 5, rep_max: 5, hold_seconds: 5 },
					{ rep_min: 5, rep_max: 5, hold_seconds: 5 },
				],
				effort_cap: 4,
				rest_seconds: null,
			},
			"reps",
		),
		"2 × 5 tenues de 5 s · effort ≤ 4/10",
	);
});
