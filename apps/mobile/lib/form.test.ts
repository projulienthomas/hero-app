import assert from "node:assert/strict";
import { test } from "node:test";

import { issueFor, isSameForm, parseOptional } from "./form.ts";

test("a number field accepts a comma, empty is null, junk is NaN", () => {
	assert.equal(parseOptional("12,5"), 12.5);
	assert.equal(parseOptional("12.5"), 12.5);
	assert.equal(parseOptional("  "), null);
	assert.ok(Number.isNaN(parseOptional("douze") as number));
});

test("the first problem of a field", () => {
	const issues = [
		{ field: "name", message: "A" },
		{ field: "rest", message: "B" },
		{ field: "name", message: "C" },
	];
	assert.equal(issueFor(issues, "name"), "A");
	assert.equal(issueFor(issues, "rest"), "B");
	assert.equal(issueFor(issues, "note"), null);
});

test("a form changed or not", () => {
	const loaded = { name: "Étape 1", sets: [{ reps: "8" }], on: false };
	assert.equal(isSameForm(loaded, { ...loaded }), true);
	assert.equal(
		isSameForm(loaded, { ...loaded, sets: [{ reps: "10" }] }),
		false,
	);
	// Changed then put back: nothing to save
	const edited = { ...loaded, name: "Étape 2" };
	assert.equal(isSameForm(loaded, { ...edited, name: "Étape 1" }), true);
	assert.equal(isSameForm(loaded, null), false);
});
