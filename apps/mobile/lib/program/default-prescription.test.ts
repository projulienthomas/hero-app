import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultRange } from "./default-prescription.ts";

test("a movement counted in reps starts at 8-12", () => {
	assert.deepEqual(defaultRange("reps"), { min: 8, max: 12 });
});

test("a timed movement starts at 30-45 seconds", () => {
	assert.deepEqual(defaultRange("duration"), { min: 30, max: 45 });
});

test("an unknown measure falls back to reps", () => {
	assert.deepEqual(defaultRange(null), { min: 8, max: 12 });
	assert.deepEqual(defaultRange(undefined), { min: 8, max: 12 });
});
