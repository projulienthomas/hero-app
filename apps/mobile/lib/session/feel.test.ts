import assert from "node:assert/strict";
import { test } from "node:test";

import {
	effortText,
	feelText,
	feelToSave,
	parseScore,
	readFeel,
} from "./feel.ts";

test("a score is a number from 0 to 10", () => {
	assert.equal(parseScore("4"), 4);
	assert.equal(parseScore("3,5"), 3.5);
	assert.equal(parseScore(""), null);
	assert.equal(parseScore("11"), null);
	assert.equal(parseScore("-1"), null);
	assert.equal(parseScore("abc"), null);
});

test("a stored feel keeps its other keys and drops invalid known ones", () => {
	assert.deepEqual(readFeel({ level: "pain", pain: 3, extra: true }), {
		level: "pain",
		pain: 3,
		extra: true,
	});
	assert.deepEqual(readFeel({ level: "x", pain: 12, note: " " }), {});
	assert.equal(readFeel("RAS"), null);
});

test("an empty feel saves as null, a note is trimmed and cut", () => {
	assert.equal(feelToSave(null), null);
	assert.equal(feelToSave({}), null);
	assert.deepEqual(feelToSave({ level: "ok", note: "  bien " }), {
		level: "ok",
		note: "bien",
	});
	assert.equal(feelToSave({ note: "x".repeat(600) })?.note?.length, 500);
});

test("a feel reads in a few words", () => {
	assert.equal(feelText({ level: "ok" }), "RAS");
	assert.equal(
		feelText({ level: "pain", pain: 3, note: "Note A" }),
		"Douleur 3/10 · Note A",
	);
	assert.equal(feelText({ pain: 2.5 }), "Douleur 2,5/10");
	assert.equal(feelText({ level: "discomfort" }), "Gêne légère");
	assert.equal(feelText({}), null);
	assert.equal(feelText(null), null);
});

test("an effort reads out of 10", () => {
	assert.equal(effortText(4), "effort 4/10");
	assert.equal(effortText(null), null);
});
