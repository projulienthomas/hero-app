import assert from "node:assert/strict";
import { test } from "node:test";

import {
	loadText,
	parsedSet,
	slotFormIssues,
	type SlotFormInput,
} from "./slot-form.ts";

const set = {
	repMin: "8",
	repMax: "12",
	loadRule: "same",
	loadValue: "",
	restSeconds: "",
};

const form: SlotFormInput = {
	restSeconds: "90",
	finisherKind: null,
	finisherCount: "",
	finisherLoadStep: "",
	finisherRestSeconds: "",
	finisherMovementId: null,
	sets: [set, { ...set, loadRule: "percent", loadValue: "-10" }],
};

const fields = (input: SlotFormInput) =>
	slotFormIssues(input).map((issue) => issue.field);

test("a coherent slot has no problem", () => {
	assert.deepEqual(slotFormIssues(form), []);
	assert.deepEqual(slotFormIssues({ ...form, restSeconds: "" }), []);
});

test("the rest is a whole number of seconds", () => {
	assert.deepEqual(fields({ ...form, restSeconds: "1,5" }), ["rest"]);
	assert.deepEqual(fields({ ...form, restSeconds: "-10" }), ["rest"]);
	assert.deepEqual(fields({ ...form, restSeconds: "x" }), ["rest"]);
});

test("each set is checked on its own", () => {
	const sets = [
		set,
		{ ...set, repMin: "12", repMax: "8" },
		{ ...set, restSeconds: "7,5" },
		{ ...set, loadRule: "step", loadValue: "deux" },
		{ ...set, repMin: "-1" },
	];
	assert.deepEqual(fields({ ...form, sets }), [
		"set:1",
		"set:2",
		"set:3",
		"set:4",
	]);
	const messages = slotFormIssues({ ...form, sets }).map((i) => i.message);
	assert.match(messages[0], /maximum/);
	assert.match(messages[2], /charge/);
});

test("a set's problem names the input to focus", () => {
	const sets = [
		set,
		{ ...set, repMin: "12", repMax: "8" },
		{ ...set, restSeconds: "7,5" },
		{ ...set, loadRule: "step", loadValue: "deux" },
		{ ...set, repMin: "-1", repMax: "x" },
		{ ...set, repMax: "1,5" },
	];
	assert.deepEqual(
		slotFormIssues({ ...form, sets }).map((issue) => issue.input),
		[
			"set:1:repMax",
			"set:2:rest",
			"set:3:load",
			"set:4:repMin",
			"set:5:repMax",
		],
	);
	assert.equal(
		slotFormIssues({ ...form, restSeconds: "x" })[0].input,
		undefined,
	);
});

test("the first set and a same load have no load value", () => {
	const first = { ...set, loadRule: "step", loadValue: "deux" };
	assert.deepEqual(fields({ ...form, sets: [first] }), []);
	assert.equal(parsedSet(first, 0).loadRule, "none");
	assert.equal(parsedSet(first, 0).loadValue, null);
	assert.deepEqual(
		fields({ ...form, sets: [set, { ...set, loadValue: "deux" }] }),
		[],
	);
	assert.equal(
		parsedSet({ ...set, loadRule: "percent", loadValue: "-7,5" }, 1).loadValue,
		-7.5,
	);
});

test("the finisher's numbers are positive and a switch needs its movement", () => {
	const drop = { ...form, finisherKind: "drop_sets", finisherCount: "-2" };
	assert.deepEqual(fields(drop), ["finisher"]);
	// Without a finisher its fields are not read
	assert.deepEqual(fields({ ...drop, finisherKind: null }), []);
	assert.deepEqual(fields({ ...form, finisherKind: "switch" }), [
		"finisher-movement",
	]);
	assert.deepEqual(
		fields({ ...form, finisherKind: "switch", finisherMovementId: "m1" }),
		[],
	);
});

test("a stored load step reads with a decimal comma and is read back", () => {
	assert.equal(loadText(2.5), "2,5");
	assert.equal(loadText(-10), "-10");
	assert.equal(loadText(null), "");
	const parsed = parsedSet(
		{ ...set, loadRule: "step", loadValue: loadText(-2.5) },
		1,
	);
	assert.equal(parsed.loadValue, -2.5);
});

test("a hold, a distance and an effort cap are checked", () => {
	const withSet = (changes: Partial<SlotFormInput["sets"][number]>) => ({
		...form,
		sets: [{ ...set, ...changes }],
	});
	assert.deepEqual(
		fields(withSet({ holdSeconds: "5", distanceM: "20,5" })),
		[],
	);
	assert.deepEqual(
		slotFormIssues(withSet({ holdSeconds: "2,5" })).map((i) => i.input),
		["set:0:hold"],
	);
	assert.deepEqual(
		slotFormIssues(withSet({ distanceM: "0" })).map((i) => i.input),
		["set:0:distance"],
	);
	assert.deepEqual(fields({ ...form, effortCap: "4" }), []);
	assert.deepEqual(fields({ ...form, effortCap: "11" }), ["effort-cap"]);
	assert.deepEqual(
		fields({ ...form, tolerancePainMax: "3", toleranceRecoveryMinutes: "30" }),
		[],
	);
	assert.deepEqual(fields({ ...form, tolerancePainMax: "12" }), ["tolerance"]);
	assert.deepEqual(fields({ ...form, toleranceRecoveryMinutes: "2,5" }), [
		"tolerance",
	]);
	assert.deepEqual(parsedSet({ ...set, holdSeconds: "5", distanceM: "" }, 0), {
		repMin: 8,
		repMax: 12,
		loadRule: "none",
		loadValue: null,
		restSeconds: null,
		holdSeconds: 5,
		distanceM: null,
	});
});

test("the duration rule's step is a whole number of seconds, 1 to 600", () => {
	const duration = { ...form, progressionRule: "duration" as const };
	assert.deepEqual(fields({ ...duration, progressionStep: "5" }), []);
	assert.deepEqual(fields({ ...duration, progressionStep: "0,5" }), [
		"progression-step",
	]);
	assert.deepEqual(fields({ ...duration, progressionStep: "601" }), [
		"progression-step",
	]);
	// Another rule has no step to check
	assert.deepEqual(fields({ ...form, progressionStep: "0,5" }), []);
});
