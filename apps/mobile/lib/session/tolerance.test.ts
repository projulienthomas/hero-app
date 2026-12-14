import assert from "node:assert/strict";
import { test } from "node:test";

import { feelText, readFeel } from "./feel.ts";
import {
	exceededText,
	isWithinTolerance,
	readTolerance,
	sharedTolerance,
	toleranceStatus,
	toleranceText,
	toleranceToSave,
} from "./tolerance.ts";

test("a stored tolerance keeps its valid known keys only", () => {
	assert.deepEqual(
		readTolerance({
			pain_max: 3,
			recovery_minutes: 30,
			next_day: true,
			consequence: "  Texte A ",
			other: 1,
		}),
		{
			pain_max: 3,
			recovery_minutes: 30,
			next_day: true,
			consequence: "Texte A",
		},
	);
	assert.deepEqual(readTolerance({ pain_max: 12, recovery_minutes: 0 }), null);
	assert.equal(readTolerance({ next_day: false, consequence: " " }), null);
	assert.equal(readTolerance("x"), null);
	assert.equal(toleranceToSave({}), null);
	assert.equal(
		toleranceToSave({ consequence: "x".repeat(600) })?.consequence?.length,
		500,
	);
});

test("a feel is within, past or not yet compared to the tolerance", () => {
	const all = { pain_max: 3, recovery_minutes: 30, next_day: true };
	assert.equal(toleranceStatus(null, { pain: 9 }), "within");
	assert.equal(toleranceStatus({ consequence: "Texte A" }, null), "within");
	assert.equal(
		toleranceStatus(all, { level: "pain", pain: 4, recovered: true }),
		"exceeded",
	);
	assert.equal(toleranceStatus(all, { pain: 2, recovered: false }), "exceeded");
	assert.equal(
		toleranceStatus(all, { pain: 2, worse_next_day: true }),
		"exceeded",
	);
	// The next day is not answered yet
	assert.equal(toleranceStatus(all, { pain: 3, recovered: true }), "unknown");
	assert.equal(
		toleranceStatus(all, { pain: 3, recovered: true, worse_next_day: false }),
		"within",
	);
	// RAS: no pain, nothing to come back from
	assert.equal(
		toleranceStatus({ pain_max: 2, recovery_minutes: 10 }, { level: "ok" }),
		"within",
	);
	assert.equal(toleranceStatus({ pain_max: 2 }, null), "unknown");
	assert.equal(
		toleranceStatus({ pain_max: 2 }, { level: "discomfort" }),
		"unknown",
	);
	assert.equal(isWithinTolerance(null, null), true);
	assert.equal(isWithinTolerance({ pain_max: 2 }, null), false);
	assert.equal(isWithinTolerance({ pain_max: 2 }, { pain: 2 }), true);
});

test("a tolerance and its consequence read as the user wrote them", () => {
	assert.equal(
		toleranceText({ pain_max: 3, recovery_minutes: 30, next_day: true }),
		"Douleur locale ≤ 3/10, revenue en 30 min au plus, pas plus forte le lendemain",
	);
	assert.equal(
		toleranceText({ next_day: true }),
		"Pas plus forte le lendemain",
	);
	assert.equal(toleranceText({ consequence: "Texte A" }), null);
	assert.equal(exceededText({ consequence: "Texte A" }), "Texte A");
	assert.equal(exceededText({ pain_max: 3 }), "Tolérance dépassée.");
});

test("a feel keeps its two answers typed and reads them", () => {
	assert.deepEqual(readFeel({ recovered: "oui", worse_next_day: false }), {
		worse_next_day: false,
	});
	assert.equal(
		feelText({ level: "pain", pain: 2, recovered: true, worse_next_day: true }),
		"Douleur 2/10 · revenue · plus forte le lendemain",
	);
});

test("a routine's feel is compared to the tolerance its exercises share", () => {
	assert.deepEqual(sharedTolerance([null, { pain_max: 3 }, { pain_max: 3 }]), {
		pain_max: 3,
	});
	assert.equal(sharedTolerance([{ pain_max: 3 }, { pain_max: 4 }]), null);
	assert.equal(sharedTolerance([null, undefined]), null);
});
