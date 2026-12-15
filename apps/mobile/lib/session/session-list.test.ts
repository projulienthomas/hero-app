import assert from "node:assert/strict";
import { test } from "node:test";

import {
	loggedSummary,
	primaryAction,
	progressText,
	sessionList,
	type ListLogged,
	type ListSlot,
} from "./session-list.ts";

const slot = (
	id: string,
	options: Partial<ListSlot> & { measure?: "reps" | "duration" } = {},
): ListSlot => ({
	id,
	movement_id: `movement-${id}`,
	set_prescriptions: [
		{ rep_min: 8, rep_max: 10 },
		{ rep_min: 8, rep_max: 10 },
	],
	alternatives: [],
	...options,
	movement: {
		id: `movement-${id}`,
		name: `Exercice ${id}`,
		measure: options.measure ?? "reps",
		unilateral: false,
	},
});

const set = (order: number, reps: number, weight = 0) => ({
	set_order: order,
	kind: "working",
	weight,
	reps,
	side: null,
	duration_seconds: null,
});

const logged = (
	id: string,
	slotId: string | null,
	movementId = `movement-${slotId}`,
): ListLogged => ({
	id,
	slot_id: slotId,
	movement_id: movementId,
	movement: { name: `Fait ${id}` },
	logged_sets: [set(1, 10, 12.5), set(2, 9, 12.5)],
});

const day = [slot("1"), slot("2", { measure: "duration" }), slot("3")];

test("a day not started lists its slots to do, the first one next", () => {
	const list = sessionList({
		slots: day,
		logged: [],
		draftSlotIds: [],
		isDone: false,
	});
	assert.deepEqual(
		list.rows.map((row) => [row.kind, row.kind === "todo" && row.isNext]),
		[
			["todo", true],
			["todo", false],
			["todo", false],
		],
	);
	assert.equal(list.rows[0].kind === "todo" && list.rows[0].dose, "2 × 8–10");
	assert.equal(list.rows[1].kind === "todo" && list.rows[1].dose, "2 × 8–10 s");
	assert.equal(progressText(list, true), "0 sur 3");
	assert.deepEqual(
		primaryAction({
			list,
			isDone: false,
			hasDay: true,
			isQuick: false,
			hasDraft: false,
		}),
		{ kind: "start" },
	);
});

test("logged exercises come first; the guided session resumes at the first slot left", () => {
	const list = sessionList({
		slots: day,
		logged: [logged("a", "1")],
		draftSlotIds: [],
		isDone: false,
	});
	assert.deepEqual(
		list.rows.map((row) => row.kind),
		["logged", "todo", "todo"],
	);
	assert.equal(list.next?.slotId, "2");
	assert.equal(progressText(list, true), "1 sur 3");
	assert.deepEqual(
		primaryAction({
			list,
			isDone: false,
			hasDay: true,
			isQuick: false,
			hasDraft: false,
		}),
		{ kind: "resume", name: "Exercice 2" },
	);
});

test("a slot logged under its movement counts; an exercise added counts on top of the day", () => {
	const list = sessionList({
		slots: day,
		logged: [logged("a", null, "movement-3"), logged("b", null, "other")],
		draftSlotIds: [],
		isDone: false,
	});
	assert.equal(list.done, 2);
	assert.equal(list.total, 4);
	assert.deepEqual(
		list.rows.map((row) => (row.kind === "logged" ? row.id : row.slotId)),
		["a", "b", "1", "2"],
	);
});

test("sets still on the phone show the slot in progress, not to do, and the counter says so", () => {
	const list = sessionList({
		slots: day,
		logged: [],
		draftSlotIds: ["1"],
		isDone: false,
	});
	assert.equal(list.rows[0].kind, "started");
	assert.equal(list.started, 1);
	assert.equal(progressText(list, true), "0 sur 3 · 1 en cours");
	assert.deepEqual(
		primaryAction({
			list,
			isDone: false,
			hasDay: true,
			isQuick: false,
			hasDraft: true,
		}),
		{ kind: "resume", name: "Exercice 1" },
	);
});

test("every slot logged: finish; a done session lists only what was logged and has no button", () => {
	const all = [logged("a", "1"), logged("b", "2"), logged("c", "3")];
	const list = sessionList({
		slots: day,
		logged: all,
		draftSlotIds: [],
		isDone: false,
	});
	assert.deepEqual(
		primaryAction({
			list,
			isDone: false,
			hasDay: true,
			isQuick: false,
			hasDraft: false,
		}),
		{ kind: "finish" },
	);
	const done = sessionList({
		slots: day,
		logged: all.slice(0, 1),
		draftSlotIds: [],
		isDone: true,
	});
	assert.deepEqual(
		done.rows.map((row) => row.kind),
		["logged"],
	);
	assert.equal(
		primaryAction({
			list: done,
			isDone: true,
			hasDay: true,
			isQuick: false,
			hasDraft: false,
		}),
		null,
	);
});

test("a routine opens its checklist; a free session adds an exercise", () => {
	const routine = sessionList({
		slots: day,
		logged: [],
		draftSlotIds: [],
		isDone: false,
	});
	assert.deepEqual(
		primaryAction({
			list: routine,
			isDone: false,
			hasDay: true,
			isQuick: true,
			hasDraft: false,
		}),
		{ kind: "routine" },
	);
	const free = sessionList({
		slots: null,
		logged: [logged("a", null, "other")],
		draftSlotIds: [],
		isDone: false,
	});
	assert.equal(progressText(free, false), "1 exercice");
	assert.deepEqual(
		primaryAction({
			list: free,
			isDone: false,
			hasDay: false,
			isQuick: false,
			hasDraft: false,
		}),
		{ kind: "add" },
	);
});

test("a slot with alternatives says how many", () => {
	const list = sessionList({
		slots: [
			slot("1", {
				alternatives: [
					{ movement: { id: "x", name: "Variante X" } },
					{ movement: { id: "y", name: "Variante Y" } },
				],
			}),
		],
		logged: [],
		draftSlotIds: [],
		isDone: false,
	});
	assert.equal(list.rows[0].kind === "todo" && list.rows[0].alternatives, 2);
});

test("a logged exercise reads its working sets in one line", () => {
	assert.equal(
		loggedSummary([set(2, 9, 12.5), set(1, 10, 12.5)]),
		"10 × 12,5 kg · 9 × 12,5 kg",
	);
	assert.equal(loggedSummary([set(1, 8)]), "8 reps");
	assert.equal(
		loggedSummary([
			{ ...set(1, 0), duration_seconds: 30 },
			{ ...set(2, 0), duration_seconds: 25 },
		]),
		"30 s · 25 s",
	);
	assert.equal(
		loggedSummary([{ ...set(1, 5), hold_seconds: 5 }]),
		"5 tenues de 5 s",
	);
	assert.equal(
		loggedSummary([
			{ ...set(1, 10, 5), side: "left" },
			{ ...set(2, 9, 5), side: "right" },
		]),
		"G 10 × 5 kg · D 9 × 5 kg",
	);
	assert.equal(
		loggedSummary([{ ...set(1, 10), kind: "warmup" }]),
		"Aucune série de travail",
	);
});
