import assert from "node:assert/strict";
import { test } from "node:test";

import { splitHistory, unfinishedText } from "./history.ts";

const TODAY = "2026-06-17";
const session = (day: number, is_done: boolean, count: number) => ({
	id: `${day}-${is_done}-${count}`,
	date_session: new Date(2026, 5, day, 23, 30).toISOString(),
	is_done,
	logged_exercises: count === 0 ? [] : [{ count }],
});

test("sets aside only the unfinished sessions without exercise of earlier days", () => {
	const sessions = [
		session(17, false, 0),
		session(16, false, 0),
		session(16, false, 2),
		session(15, true, 0),
		session(14, true, 3),
	];
	const { shown, empty } = splitHistory(sessions, TODAY);
	assert.deepEqual(
		empty.map((s) => s.id),
		["16-false-0"],
	);
	assert.equal(shown.length, 4);
});

test("says what an unfinished session is", () => {
	assert.equal(unfinishedText(session(17, false, 0), TODAY), "En cours");
	assert.equal(unfinishedText(session(16, false, 0), TODAY), "Rien de noté");
	assert.equal(unfinishedText(session(16, false, 2), TODAY), "Pas terminée");
	assert.equal(unfinishedText(session(16, true, 2), TODAY), null);
});
