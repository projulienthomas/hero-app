// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { loadLabel, setLabel, targetLabel } from "./load-format.ts";

test("a load reads with a decimal comma, PDC only for a body weight movement", () => {
	assert.equal(loadLabel(67.5, "external"), "67,5 kg");
	assert.equal(loadLabel(0, "external"), "0 kg");
	assert.equal(loadLabel(0, "bodyweight_plus"), "PDC");
	assert.equal(loadLabel(10, "bodyweight_plus"), "10 kg");
	assert.equal(loadLabel(0, "assisted"), "PDC");
	assert.equal(loadLabel(0, "none"), null);
});

test("a set reads with its load and its reps or seconds", () => {
	const barbell = { load_type: "external", measure: "reps" };
	const plank = { load_type: "bodyweight_plus", measure: "duration" };
	const drill = { load_type: "none", measure: "reps" };
	assert.equal(setLabel({ weight: 62.5, count: 8 }, barbell), "62,5×8");
	assert.equal(setLabel({ weight: 0, count: 45 }, plank), "45 s");
	assert.equal(setLabel({ weight: 5, count: 30 }, plank), "5 kg · 30 s");
	assert.equal(setLabel({ weight: 0, count: 10 }, drill), "10 reps");
	assert.equal(
		setLabel({ weight: 0, count: 8 }, { ...plank, measure: "reps" }),
		"PDC×8",
	);
});

test("a target reads like the sets, PDC only for a body weight movement", () => {
	const barbell = { load_type: "external", measure: "reps" };
	const assisted = { load_type: "assisted", measure: "reps" };
	const drill = { load_type: "none", measure: "reps" };
	const plank = { load_type: "bodyweight_plus", measure: "duration" };
	const range = { repMin: 6, repMax: 8 };
	assert.equal(
		targetLabel({ weight: 62.5, ...range }, barbell),
		"62,5 kg × 6-8",
	);
	assert.equal(targetLabel({ weight: 0, ...range }, barbell), "0 kg × 6-8");
	assert.equal(targetLabel({ weight: 0, ...range }, assisted), "PDC × 6-8");
	assert.equal(targetLabel({ weight: 0, ...range }, drill), "6-8 reps");
	assert.equal(targetLabel({ weight: null, ...range }, drill), "6-8 reps");
	assert.equal(
		targetLabel({ weight: 5, repMin: 30, repMax: 30 }, plank),
		"5 kg · 30 s",
	);
	assert.equal(
		targetLabel({ weight: null, repMin: null, repMax: null }, barbell),
		null,
	);
});

test("the guided session's last sets read like every other list", () => {
	// A 0 kg set of an external load movement is not body weight
	assert.equal(
		setLabel(
			{ weight: 0, count: 8 },
			{ load_type: "external", measure: "reps" },
		),
		"0×8",
	);
	assert.equal(
		setLabel({ weight: 0, count: 8 }, { load_type: "none", measure: "reps" }),
		"8 reps",
	);
});
