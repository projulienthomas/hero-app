import assert from "node:assert/strict";
import { test } from "node:test";

import { movementFormIssues } from "./movement-form.ts";

const form = { name: "Mouvement A", loadType: "external", increment: "2,5" };
const fields = (input: typeof form) =>
	movementFormIssues(input).map((issue) => issue.field);

test("a named movement with a positive step has no problem", () => {
	assert.deepEqual(fields(form), []);
	assert.deepEqual(fields({ ...form, increment: "" }), []);
});

test("the name is required", () => {
	assert.deepEqual(fields({ ...form, name: "   " }), ["name"]);
});

test("the load step is a positive number", () => {
	assert.deepEqual(fields({ ...form, increment: "0" }), ["increment"]);
	assert.deepEqual(fields({ ...form, increment: "-1" }), ["increment"]);
	assert.deepEqual(fields({ ...form, increment: "abc" }), ["increment"]);
	assert.deepEqual(fields({ ...form, name: "", increment: "abc" }), [
		"name",
		"increment",
	]);
});

test("without a load, the hidden step is not checked", () => {
	assert.deepEqual(fields({ ...form, loadType: "none", increment: "abc" }), []);
});

test("the name is not one of the user's other movements", () => {
	const taken = ["Mouvement B", " mouvement a "];
	assert.deepEqual(
		movementFormIssues(form, taken).map((issue) => issue.field),
		["name"],
	);
	assert.deepEqual(movementFormIssues(form, ["Mouvement B"]), []);
});
