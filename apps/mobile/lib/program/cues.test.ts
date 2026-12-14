import assert from "node:assert/strict";
import { test } from "node:test";

import { cueSections, cuesToSave, hasCues, readCues } from "./cues.ts";

test("only the known parts with text are read", () => {
	assert.deepEqual(
		readCues({ setup: "  Debout ", errors: "", other: "x", feel: 3 }),
		{ setup: "Debout" },
	);
	assert.deepEqual(readCues(null), {});
	assert.deepEqual(readCues(["setup"]), {});
});

test("empty parts save as null", () => {
	assert.equal(cuesToSave({ setup: " ", execution: "" }), null);
	assert.deepEqual(cuesToSave({ execution: "Lentement" }), {
		execution: "Lentement",
	});
});

test("the sections follow the order of the parts, the note last", () => {
	const sections = cueSections(
		{ stop_rule: "Arrêt A", setup: "Position A" },
		"Note A",
	);
	assert.deepEqual(
		sections.map((s) => [s.label, s.text]),
		[
			["Position de départ", "Position A"],
			["Critère d’arrêt", "Arrêt A"],
			["Note", "Note A"],
		],
	);
});

test("a note alone is enough to show the sheet", () => {
	assert.equal(hasCues(null, "Note A"), true);
	assert.equal(hasCues(null, "  "), false);
	assert.equal(hasCues({}, null), false);
});
