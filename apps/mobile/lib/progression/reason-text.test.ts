// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { stagnationSentence } from "./reason-text.ts";

test("a stall reads « tiens » for a timed movement and « vise » otherwise", () => {
	assert.equal(
		stagnationSentence("stalled", "duration"),
		"Trois séances sans progresser : même objectif, tiens au moins le bas de la fourchette.",
	);
	assert.equal(
		stagnationSentence("stalled", "reps"),
		"Trois séances sans progresser : même objectif, vise au moins le bas de la fourchette.",
	);
});

test("a deload reads the same whatever the measure; other reasons have no sentence", () => {
	for (const measure of ["reps", "duration"] as const) {
		assert.equal(
			stagnationSentence("deload", measure),
			"Trois séances sans progresser : on allège pour repartir.",
		);
		assert.equal(stagnationSentence("repeat", measure), null);
		assert.equal(stagnationSentence(null, measure), null);
	}
});
