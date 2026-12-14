// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { listedSessionsOf, sessionPreview } from "./preview.ts";

const row = (id: string, extra: Record<string, unknown> = {}) => ({
	id,
	date_session: "2026-03-02T18:30:00.000Z",
	...extra,
});

test("the sessions of a paged list, a plain list and a single session", () => {
	assert.deepEqual(
		listedSessionsOf({ pages: [[row("a"), row("b")], [row("c")]] }).map(
			(s) => s.id,
		),
		["a", "b", "c"],
	);
	assert.deepEqual(
		listedSessionsOf([row("a"), row("b")]).map((s) => s.id),
		["a", "b"],
	);
	assert.deepEqual(
		listedSessionsOf(row("a")).map((s) => s.id),
		["a"],
	);
	assert.deepEqual(listedSessionsOf(null), []);
	assert.deepEqual(listedSessionsOf(undefined), []);
	assert.deepEqual(listedSessionsOf({ other: 1 }), []);
});

test("the preview comes from a paged list, with defaults for what it lacks", () => {
	const preview = sessionPreview("b", [
		{ pages: [[row("a")], [row("b", { label: "Séance A", is_done: true })]] },
	]);
	assert.deepEqual(preview, {
		id: "b",
		date_session: "2026-03-02T18:30:00.000Z",
		place_id: null,
		label: "Séance A",
		is_done: true,
		program_day_id: null,
		comment: null,
		body_weight: 0,
		started_at: null,
		ended_at: null,
		owner_id: "",
		created_at: "",
		updated_at: "",
		program_day: null,
		logged_exercises: [],
	});
});

test("the preview comes from a plain list or a single session", () => {
	assert.equal(
		sessionPreview("b", [[row("a"), row("b", { body_weight: 72 })]])
			?.body_weight,
		72,
	);
	assert.equal(
		sessionPreview("a", [row("a", { program_day_id: "d1" })])?.program_day_id,
		"d1",
	);
});

test("the first cached query that holds the session wins", () => {
	const preview = sessionPreview("a", [
		[row("x")],
		[row("a", { label: "Première" })],
		row("a", { label: "Seconde" }),
	]);
	assert.equal(preview?.label, "Première");
});

test("no preview for an unknown id or a row without its day", () => {
	assert.equal(sessionPreview("z", [[row("a")], row("b")]), undefined);
	assert.equal(sessionPreview("a", []), undefined);
	assert.equal(
		sessionPreview("a", [[{ id: "a", label: "Sans date" }]]),
		undefined,
	);
	// A row without its day is skipped, a later one with it is used
	assert.equal(
		sessionPreview("a", [[{ id: "a" }], [row("a", { label: "Datée" })]])?.label,
		"Datée",
	);
});
