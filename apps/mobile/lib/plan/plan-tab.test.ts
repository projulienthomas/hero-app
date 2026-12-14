import assert from "node:assert/strict";
import { test } from "node:test";

import type { ActiveDay } from "../pathway/model.ts";
import { pathwayState, timeline } from "../pathway/position.ts";
import { slotDoseLine } from "../program/dose-text.ts";
import {
	cadenceShortText,
	criteriaCountText,
	executionModeText,
	friezeSteps,
	headlineGoal,
	planDayGroups,
	stageDayText,
} from "./plan-tab.ts";

const TODAY = "2026-12-14";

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

test("stageDayText: the day in the stage and its indicative length", () => {
	assert.equal(stageDayText(12, 28), "Jour 12 / ~28 j");
	assert.equal(stageDayText(1, null), "Jour 1");
	assert.equal(stageDayText(null, 28), null);
});

test("criteriaCountText: met over total, nothing without criteria", () => {
	assert.equal(criteriaCountText(3, 5), "3/5 critères");
	assert.equal(criteriaCountText(0, 1), "0/1 critère");
	assert.equal(criteriaCountText(0, 0), null);
});

test("cadenceShortText: per day, per week, free, with a gap", () => {
	assert.equal(cadenceShortText("per_day", 2, 3), "2× / jour · 3 h entre deux");
	assert.equal(cadenceShortText("per_week", 3, null), "3× / semaine");
	assert.equal(cadenceShortText("free", null, null), "En rotation");
	assert.equal(cadenceShortText("per_week", null, null), "En rotation");
});

test("executionModeText", () => {
	assert.equal(executionModeText("quick"), "Routine express");
	assert.equal(executionModeText("guided"), "Séance guidée");
});

test("friezeSteps: the stages in order with their state", () => {
	const stages = [
		{ id: "s2", name: "Étape 2", position: 1, expected_days: 21 },
		{ id: "s1", name: "Étape 1", position: 0, expected_days: 14 },
		{ id: "s3", name: "Étape 3", position: 2, expected_days: null },
	];
	const transitions = [
		{
			id: "t1",
			from_stage_id: null,
			to_stage_id: "s1",
			to_stage_name: "Étape 1",
			kind: "start" as const,
			effective_on: "2026-11-01",
			created_at: "2026-11-01T08:00:00Z",
		},
		{
			id: "t2",
			from_stage_id: "s1",
			to_stage_id: "s2",
			to_stage_name: "Étape 2",
			kind: "advance" as const,
			effective_on: "2026-12-03",
			created_at: "2026-12-03T08:00:00Z",
		},
	];
	const segments = timeline(stages, transitions, TODAY);
	assert.deepEqual(
		friezeSteps(segments).map((step) => [step.number, step.name, step.state]),
		[
			[1, "Étape 1", "past"],
			[2, "Étape 2", "current"],
			[3, "Étape 3", "upcoming"],
		],
	);
	const state = pathwayState("w", stages, transitions, TODAY);
	assert.equal(stageDayText(state.daysInStage, 21), "Jour 12 / ~21 j");
});

test("planDayGroups: days of the current stages and days linked to no stage first", () => {
	const groups = planDayGroups({
		days: [day("a"), day("b"), day("c"), day("d")],
		stageDays: [
			{ stage_id: "s1", program_day_id: "a" },
			{ stage_id: "s2", program_day_id: "b" },
			{ stage_id: "s2", program_day_id: "c" },
			{ stage_id: "s3", program_day_id: "c" },
		],
		states: [
			{ status: "active", stageId: "s3" },
			{ status: "not_started", stageId: null },
		],
		stages: [
			{ id: "s1", name: "Étape 1" },
			{ id: "s2", name: "Étape 2" },
			{ id: "s3", name: "Étape 3" },
		],
	});
	assert.deepEqual(
		groups.current.map((row) => [row.day.id, row.stageNames]),
		[
			["c", ["Étape 2", "Étape 3"]],
			["d", []],
		],
	);
	assert.deepEqual(
		groups.others.map((row) => [row.day.id, row.stageNames]),
		[
			["a", ["Étape 1"]],
			["b", ["Étape 2"]],
		],
	);
});

test("planDayGroups: without pathways every day is current", () => {
	const groups = planDayGroups({
		days: [day("a"), day("b")],
		stageDays: [],
		states: [],
		stages: [],
	});
	assert.equal(groups.current.length, 2);
	assert.equal(groups.others.length, 0);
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

test("a slot's dose as the Séances view reads it", () => {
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
