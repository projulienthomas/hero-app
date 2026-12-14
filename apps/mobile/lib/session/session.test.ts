// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
	applyPlaceSwaps,
	completeStep,
	createDraft,
	currentIndex,
	exercisesToSend,
	hasUnsent,
	isFinished,
	isStale,
	markSent,
	parseDraft,
	setExerciseFeel,
	skipLoggedElsewhere,
	skipStep,
	sidesInDraft,
	unsentCount,
	unsentExercises,
	type DraftSlot,
} from "./draft.ts";
import { LIVE_SESSION_MAX_MS, sessionEndTime } from "./session-end.ts";
import {
	adjustRest,
	remainingSeconds,
	restPhase,
	secondsUntilEnd,
	startRest,
} from "./rest.ts";
import { buildSetQueue, type QueueSlot } from "./set-queue.ts";

const slot = (
	id: string,
	position: number,
	sets: number,
	extra: Partial<QueueSlot> = {},
): QueueSlot => ({
	id,
	movementId: `m-${id}`,
	position,
	supersetGroup: null,
	restSeconds: 120,
	unilateral: false,
	restPerSide: false,
	sets: Array.from({ length: sets }, (_, i) => ({
		position: i + 1,
		restSeconds: null,
	})),
	...extra,
});

const order = (steps: ReturnType<typeof buildSetQueue>) =>
	steps.map(
		(s) =>
			`${s.slotId}${s.setIndex + 1}${s.side ? s.side[0] : ""}:${s.restAfterSeconds}`,
	);

describe("set queue", () => {
	test("lone slots: sets in order, the slot's rest after each, none after the last", () => {
		const queue = buildSetQueue([slot("B", 2, 2), slot("A", 1, 2)]);
		assert.deepEqual(order(queue), ["A1:120", "A2:120", "B1:120", "B2:0"]);
		assert.deepEqual(
			queue.map((s) => s.isLastOfSlot),
			[false, true, false, true],
		);
	});

	test("a set's own rest wins over the slot's", () => {
		const queue = buildSetQueue([
			slot("A", 1, 2, {
				sets: [
					{ position: 1, restSeconds: 180 },
					{ position: 2, restSeconds: null },
				],
			}),
			slot("B", 2, 1),
		]);
		assert.deepEqual(order(queue), ["A1:180", "A2:120", "B1:0"]);
	});

	test("superset: round by round, short transition, full rest after the round", () => {
		const queue = buildSetQueue([
			slot("A", 1, 3, { supersetGroup: 1, restSeconds: 90 }),
			slot("B", 2, 2, { supersetGroup: 1, restSeconds: 60 }),
			slot("C", 3, 1),
		]);
		// B has one set less: it drops out of the last round
		assert.deepEqual(order(queue), [
			"A1:15",
			"B1:60",
			"A2:15",
			"B2:60",
			"A3:90",
			"C1:0",
		]);
		assert.deepEqual(
			queue.filter((s) => s.isLastOfSlot).map((s) => s.key),
			["B:1:-", "A:2:-", "C:0:-"],
		);
	});

	test("superset members need not be adjacent in the day", () => {
		const queue = buildSetQueue([
			slot("A", 1, 1, { supersetGroup: 7 }),
			slot("X", 2, 1),
			slot("B", 3, 1, { supersetGroup: 7 }),
		]);
		assert.deepEqual(
			queue.map((s) => s.slotId),
			["A", "B", "X"],
		);
	});

	test("unilateral: left then right; rest after each side only with rest per side", () => {
		const straight = buildSetQueue([slot("A", 1, 2, { unilateral: true })]);
		assert.deepEqual(order(straight), ["A1l:0", "A1r:120", "A2l:0", "A2r:0"]);
		const perSide = buildSetQueue([
			slot("A", 1, 1, { unilateral: true, restPerSide: true }),
		]);
		assert.deepEqual(order(perSide), ["A1l:120", "A1r:0"]);
	});

	test("warm-up sets come before the first working set, with a short rest", () => {
		const queue = buildSetQueue([
			slot("A", 1, 2, {
				warmup: [
					{ weight: 20, reps: 8 },
					{ weight: 40, reps: 3 },
				],
			}),
		]);
		assert.deepEqual(
			queue.map((s) => `${s.kind}:${s.restAfterSeconds}`),
			["warmup:60", "warmup:60", "working:120", "working:0"],
		);
		assert.equal(queue[0].key, "A:w0:-");
		assert.equal(queue[2].key, "A:0:-", "working keys are unchanged");
	});

	test("drop sets follow the last set with no rest; the slot's rest comes after them", () => {
		const queue = buildSetQueue([
			slot("A", 1, 2, {
				finisher: {
					kind: "drop_sets",
					count: 2,
					restSeconds: null,
					movementId: null,
				},
			}),
			slot("B", 2, 1),
		]);
		assert.deepEqual(
			queue.map((s) => `${s.key}:${s.kind}:${s.restAfterSeconds}`),
			[
				"A:0:-:working:120",
				"A:1:-:working:0",
				"A:f0:-:drop:0",
				"A:f1:-:drop:120",
				"B:0:-:working:0",
			],
		);
		assert.deepEqual(
			queue.filter((s) => s.isLastOfSlot).map((s) => s.key),
			["A:f1:-", "B:0:-"],
		);
	});

	test("a switch is one part on the other movement; mini-sets pause about ten seconds", () => {
		const switchQueue = buildSetQueue([
			slot("A", 1, 1, {
				finisher: {
					kind: "switch",
					count: 3,
					restSeconds: null,
					movementId: "m-upright",
				},
			}),
		]);
		assert.deepEqual(
			switchQueue.map((s) => [s.kind, s.movementId]),
			[
				["working", "m-A"],
				["switch", "m-upright"],
			],
		);
		const mini = buildSetQueue([
			slot("A", 1, 1, {
				finisher: {
					kind: "mini_sets",
					count: 3,
					restSeconds: null,
					movementId: null,
				},
			}),
		]);
		assert.deepEqual(
			mini.map((s) => s.restAfterSeconds),
			[10, 10, 10, 0],
		);
	});

	test("a slot without rest uses the default", () => {
		const queue = buildSetQueue([slot("A", 1, 2, { restSeconds: null })], {
			defaultRestSeconds: 75,
		});
		assert.equal(queue[0].restAfterSeconds, 75);
	});
});

describe("rest timer", () => {
	const t0 = Date.UTC(2026, 9, 16, 9, 0, 0);

	test("remaining time comes from the clock, not from ticks", () => {
		const timer = startRest(90, t0);
		assert.equal(remainingSeconds(timer, t0), 90);
		assert.equal(remainingSeconds(timer, t0 + 500), 90, "rounded up");
		// The app was in the background for a minute: nothing to replay
		assert.equal(remainingSeconds(timer, t0 + 60_000), 30);
		assert.equal(restPhase(timer, t0 + 60_000), "resting");
		assert.equal(restPhase(timer, t0 + 81_000), "ready");
		assert.equal(restPhase(timer, t0 + 90_000), "done");
		assert.equal(remainingSeconds(timer, t0 + 600_000), 0);
	});

	test("adding or removing time never ends the rest in the past", () => {
		const timer = startRest(90, t0);
		assert.equal(adjustRest(timer, 15, t0).durationSeconds, 105);
		assert.equal(adjustRest(timer, -15, t0).durationSeconds, 75);
		const shortened = adjustRest(timer, -120, t0 + 40_000);
		assert.equal(shortened.durationSeconds, 40);
		assert.equal(remainingSeconds(shortened, t0 + 40_000), 0);
	});

	test("the notification is scheduled for the end, and not once it is over", () => {
		const timer = startRest(90, t0);
		assert.equal(secondsUntilEnd(timer, t0 + 30_000), 60);
		assert.equal(secondsUntilEnd(timer, t0 + 90_000), null);
	});
});

describe("session draft", () => {
	const queue = buildSetQueue([
		slot("A", 1, 2, { supersetGroup: 1 }),
		slot("B", 2, 2, { supersetGroup: 1 }),
	]);
	const at = (minute: number) => new Date(Date.UTC(2026, 9, 16, 9, minute));
	let ids = 0;
	const newId = () => `ex-${++ids}`;

	test("the place's variants are put in once, never over a started slot or a swap by hand", () => {
		let draft = createDraft("s-place", at(0));
		draft = completeStep(draft, queue, 0, { weight: 50, reps: 10 }, at(1), newId);
		draft = { ...draft, swaps: { C: "m-hand" } };
		const placed = applyPlaceSwaps(
			draft,
			queue,
			{ A: "m-variant-a", B: "m-variant-b", C: "m-variant-c" },
			at(2),
		);
		assert.deepEqual(placed.swaps, { B: "m-variant-b", C: "m-hand" });
		assert.equal(placed.placeApplied, true);
		assert.equal(applyPlaceSwaps(placed, queue, { B: "m-other" }, at(3)), placed);
	});

	test("an exercise is ready to send once its slot is done, with its sets in order", () => {
		let draft = createDraft("s1", at(0));
		draft = completeStep(
			draft,
			queue,
			0,
			{ weight: 50, reps: 10 },
			at(1),
			newId,
		);
		assert.equal(draft.stepIndex, 1);
		assert.deepEqual(draft.rest, {
			startedAt: at(1).getTime(),
			durationSeconds: 15,
		});
		draft = completeStep(
			draft,
			queue,
			1,
			{ weight: 20, reps: 12 },
			at(2),
			newId,
		);
		draft = completeStep(
			draft,
			queue,
			2,
			{ weight: 50, reps: 9 },
			at(5),
			newId,
		);
		assert.deepEqual(
			exercisesToSend(draft, queue).map((p) => p.slotId),
			["A"],
			"A is done, B is not",
		);
		draft = completeStep(
			draft,
			queue,
			3,
			{ weight: 20, reps: 11 },
			at(6),
			newId,
		);
		assert.equal(draft.rest, null, "no rest after the last set");
		assert.ok(isFinished(draft, queue));

		const payloads = exercisesToSend(draft, queue);
		assert.deepEqual(
			payloads.map((p) => [p.slotId, p.movementId, p.sets.map((s) => s.reps)]),
			[
				["A", "m-A", [10, 9]],
				["B", "m-B", [12, 11]],
			],
		);
		assert.equal(payloads[0].sets[1].completed_at, at(5).toISOString());
	});

	test("an exercise is sent once; an edit after the send makes it pending again", () => {
		let draft = createDraft("s1", at(0));
		for (let i = 0; i < queue.length; i++) {
			draft = completeStep(
				draft,
				queue,
				i,
				{ weight: 10, reps: 10 },
				at(i),
				newId,
			);
		}
		const [a] = exercisesToSend(draft, queue);
		// Response lost: the same id and revision are sent again, the server upserts on the id
		assert.equal(exercisesToSend(draft, queue)[0].id, a.id);
		draft = markSent(draft, a.slotId, a.revision);
		assert.deepEqual(
			exercisesToSend(draft, queue).map((p) => p.slotId),
			["B"],
		);
		draft = completeStep(
			draft,
			queue,
			0,
			{ weight: 12.5, reps: 10 },
			at(9),
			newId,
		);
		const resend = exercisesToSend(draft, queue).find((p) => p.slotId === "A");
		assert.equal(resend?.id, a.id, "same logged exercise, rewritten");
		// A confirmation of the older revision does not hide the edit
		draft = markSent(draft, "A", a.revision);
		assert.ok(hasUnsent(draft));
	});

	test("the hold of a set and the feel of an exercise are sent; a feel noted later resends it", () => {
		let draft = createDraft("s1", at(0));
		// A's two sets (the superset alternates A and B)
		for (const i of [0, 2]) {
			draft = completeStep(
				draft,
				queue,
				i,
				{ weight: 0, reps: 5, holdSeconds: 5 },
				at(i),
				newId,
			);
		}
		const [a] = exercisesToSend(draft, queue);
		assert.equal(a.sets[0].hold_seconds, 5);
		assert.equal(a.effort, null);
		assert.equal(a.feel, null);
		draft = markSent(draft, "A", a.revision);
		assert.equal(hasUnsent(draft), false);

		draft = setExerciseFeel(
			draft,
			"A",
			{ effort: 4, feel: { level: "ok" } },
			at(3),
		);
		const [again] = exercisesToSend(draft, queue);
		assert.equal(again.id, a.id, "the same logged exercise, rewritten");
		assert.equal(again.effort, 4);
		assert.deepEqual(again.feel, { level: "ok" });
		assert.deepEqual(
			unsentExercises(draft, [
				{ id: "A", movementId: "m-A", measure: "reps", finisherKind: null },
			]).payloads[0].effort,
			4,
		);
		// A slot without a done set has nothing to note
		assert.equal(
			setExerciseFeel(draft, "B", { effort: 2, feel: null }, at(4)),
			draft,
		);
	});

	test("skipped sets complete the slot without being logged", () => {
		let draft = createDraft("s1", at(0));
		draft = completeStep(
			draft,
			queue,
			0,
			{ weight: 50, reps: 10 },
			at(1),
			newId,
		);
		draft = skipStep(draft, queue, 1, at(2));
		draft = skipStep(draft, queue, 2, at(2));
		draft = skipStep(draft, queue, 3, at(2));
		assert.ok(isFinished(draft, queue));
		assert.deepEqual(
			exercisesToSend(draft, queue).map((p) => [p.slotId, p.sets.length]),
			[["A", 1]],
			"B has no done set: nothing to log",
		);
	});

	test("warm-up and finisher sets are sent with their kind", () => {
		const withParts = buildSetQueue([
			slot("A", 1, 1, {
				warmup: [{ weight: 20, reps: 8 }],
				finisher: {
					kind: "drop_sets",
					count: 1,
					restSeconds: null,
					movementId: null,
				},
			}),
		]);
		let draft = createDraft("s1", at(0));
		withParts.forEach((_, i) => {
			draft = completeStep(
				draft,
				withParts,
				i,
				{ weight: 50 - i * 10, reps: 8 },
				at(i),
				newId,
			);
		});
		assert.deepEqual(
			exercisesToSend(draft, withParts)[0].sets.map((s) => s.kind),
			["warmup", "working", "drop"],
		);
	});

	test("each set is sent with the target the app proposed", () => {
		const one = buildSetQueue([slot("A", 1, 1)]);
		const draft = completeStep(
			createDraft("s1", at(0)),
			one,
			0,
			{
				weight: 52.5,
				reps: 8,
				target: { weight: 52.5, repMin: 6, repMax: 8, reason: "increase" },
			},
			at(1),
			newId,
		);
		const [set] = exercisesToSend(draft, one)[0].sets;
		assert.deepEqual(
			[
				set.target_weight,
				set.target_rep_min,
				set.target_rep_max,
				set.target_reason,
			],
			[52.5, 6, 8, "increase"],
		);
		const untargeted = completeStep(
			createDraft("s1", at(0)),
			one,
			0,
			{ weight: 50, reps: 8 },
			at(1),
			newId,
		);
		assert.equal(
			exercisesToSend(untargeted, one)[0].sets[0].target_reason,
			null,
		);
	});

	test("the current step is found by key when the queue changes", () => {
		const before = buildSetQueue([slot("A", 1, 2), slot("B", 2, 1)]);
		let draft = completeStep(
			createDraft("s1", at(0)),
			before,
			0,
			{ weight: 60, reps: 8 },
			at(1),
			newId,
		);
		assert.equal(before[currentIndex(draft, before)].key, "A:1:-");
		// History arrives: two warm-up sets are inserted before A's sets
		const after = buildSetQueue([
			slot("A", 1, 2, {
				warmup: [
					{ weight: 20, reps: 8 },
					{ weight: 40, reps: 3 },
				],
			}),
			slot("B", 2, 1),
		]);
		assert.equal(after[currentIndex(draft, after)].key, "A:1:-");
		draft = completeStep(
			draft,
			after,
			currentIndex(draft, after),
			{ weight: 60, reps: 7 },
			at(2),
			newId,
		);
		assert.equal(after[currentIndex(draft, after)].key, "B:0:-");
	});

	test("a slot logged outside the guided session is skipped, not logged again", () => {
		const two = buildSetQueue([slot("A", 1, 2), slot("B", 2, 2)]);
		let draft = createDraft("s1", at(0));
		draft = skipLoggedElsewhere(draft, two, ["A"], at(1));
		assert.equal(two[currentIndex(draft, two)].key, "B:0:-");
		assert.deepEqual(draft.skipped, ["A:0:-", "A:1:-"]);
		assert.equal(
			skipLoggedElsewhere(draft, two, ["A"], at(2)),
			draft,
			"nothing left to skip: same draft",
		);
		assert.deepEqual(exercisesToSend(draft, two), []);
	});

	test("a timed movement sends seconds, with reps 0", () => {
		const timed = buildSetQueue([slot("A", 1, 1, { measure: "duration" })]);
		assert.equal(timed[0].measure, "duration");
		const draft = completeStep(
			createDraft("s1", at(0)),
			timed,
			0,
			{ weight: 0, reps: 45 },
			at(1),
			newId,
		);
		const [set] = exercisesToSend(draft, timed)[0].sets;
		assert.deepEqual([set.reps, set.duration_seconds], [0, 45]);
		const counted = buildSetQueue([slot("B", 1, 1)]);
		const repsDraft = completeStep(
			createDraft("s1", at(0)),
			counted,
			0,
			{ weight: 50, reps: 8 },
			at(1),
			newId,
		);
		assert.equal(
			exercisesToSend(repsDraft, counted)[0].sets[0].duration_seconds,
			null,
		);
	});

	test("finishing early sends unfinished slots too", () => {
		let draft = createDraft("s1", at(0));
		draft = completeStep(
			draft,
			queue,
			0,
			{ weight: 50, reps: 10 },
			at(1),
			newId,
		);
		assert.deepEqual(exercisesToSend(draft, queue), []);
		assert.equal(
			exercisesToSend(draft, queue, { includeIncomplete: true }).length,
			1,
		);
	});

	test("stored drafts are checked and a stale one is detected", () => {
		const draft = createDraft("s1", at(0));
		assert.deepEqual(parseDraft(JSON.parse(JSON.stringify(draft))), draft);
		assert.equal(parseDraft({ ...draft, version: 99 }), null);
		assert.equal(parseDraft("garbage"), null);
		assert.equal(isStale(draft, at(60)), false);
		assert.equal(
			isStale(draft, new Date(at(0).getTime() + 5 * 3600_000)),
			true,
		);
	});
});

test("sidesInDraft: a started slot keeps the sides it was done with", () => {
	const draft = createDraft("s1", new Date("2026-10-16T10:00:00Z"));
	const done = { weight: 20, reps: 8, completedAt: "2026-10-16T10:01:00Z" };
	assert.equal(sidesInDraft(draft, "a"), null);
	assert.equal(sidesInDraft({ ...draft, sets: { "a:0:-": done } }, "a"), false);
	assert.equal(
		sidesInDraft({ ...draft, skipped: ["a:w0:-", "a:0:left"] }, "a"),
		true,
	);
	// Warm-up and finisher keys say nothing about sides; other slots do not count
	assert.equal(
		sidesInDraft(
			{ ...draft, sets: { "a:w0:-": done, "b:0:right": done } },
			"a",
		),
		null,
	);
});

describe("finishing from the session screen", () => {
	const t = (minutes: number) => new Date(Date.UTC(2026, 11, 7, 18, minutes));
	const info = (id: string, extra: Partial<DraftSlot> = {}): DraftSlot => ({
		id,
		movementId: `m-${id}`,
		measure: "reps",
		finisherKind: null,
		...extra,
	});
	let n = 0;
	const id = () => `id-${++n}`;

	test("without the queue, the draft's sets are sent as the guided session sends them", () => {
		// A unilateral key lift with a warm-up and drop sets, in a superset with a timed slot
		const queue = buildSetQueue([
			slot("A", 1, 2, {
				unilateral: true,
				supersetGroup: 1,
				warmup: [
					{ weight: 20, reps: 8 },
					{ weight: 30, reps: 5 },
				],
				finisher: {
					kind: "drop_sets",
					count: 2,
					restSeconds: null,
					movementId: null,
				},
			}),
			slot("B", 2, 2, { supersetGroup: 1, measure: "duration" }),
		]);
		let draft = createDraft("s1", t(0));
		queue.forEach((_, i) => {
			draft = completeStep(
				draft,
				queue,
				i,
				{
					weight: 40 + i,
					reps: 10 + i,
					target: { weight: 40, repMin: 6, repMax: 8, reason: "deload" },
				},
				t(i),
				id,
			);
		});
		const { payloads, missing } = unsentExercises(draft, [
			info("A", { finisherKind: "drop_sets" }),
			info("B", { measure: "duration" }),
		]);
		assert.deepEqual(missing, []);
		const byQueue = exercisesToSend(draft, queue, { includeIncomplete: true });
		assert.deepEqual(
			[...payloads].sort((a, b) => a.slotId.localeCompare(b.slotId)),
			[...byQueue].sort((a, b) => a.slotId.localeCompare(b.slotId)),
		);
		const a = payloads.find((p) => p.slotId === "A");
		assert.deepEqual(
			a?.sets.map((s) => `${s.kind}:${s.side ?? "-"}`),
			[
				"warmup:-",
				"warmup:-",
				"working:left",
				"working:right",
				"working:left",
				"working:right",
				"drop:-",
				"drop:-",
			],
		);
		// A deload is kept as a reason the database accepts
		assert.equal(a?.sets[2].target_reason, "derived");
		const b = payloads.find((p) => p.slotId === "B");
		assert.deepEqual(
			b?.sets.map((s) => [s.reps, s.duration_seconds !== null]),
			b?.sets.map((s) => [0, true]),
		);
	});

	test("an unfinished slot is sent too, with the swapped movement", () => {
		const queue = buildSetQueue([slot("A", 1, 3)]);
		let draft = createDraft("s1", t(0));
		draft = completeStep(draft, queue, 0, { weight: 50, reps: 5 }, t(1), id);
		draft = completeStep(draft, queue, 1, { weight: 50, reps: 4 }, t(3), id);
		assert.deepEqual(exercisesToSend(draft, queue), [], "not complete");
		const { payloads } = unsentExercises(draft, [
			info("A", { movementId: "alternative" }),
		]);
		assert.equal(payloads.length, 1);
		assert.equal(payloads[0].movementId, "alternative");
		assert.deepEqual(
			payloads[0].sets.map((s) => s.reps),
			[5, 4],
		);
		assert.equal(payloads[0].id, draft.exercises.A.id, "idempotent on the id");
	});

	test("a confirmed exercise is not sent again; a slot gone from the program is reported", () => {
		const queue = buildSetQueue([slot("A", 1, 1), slot("B", 2, 1)]);
		let draft = createDraft("s1", t(0));
		draft = completeStep(draft, queue, 0, { weight: 50, reps: 5 }, t(1), id);
		draft = completeStep(draft, queue, 1, { weight: 30, reps: 9 }, t(2), id);
		assert.equal(unsentCount(draft), 2);
		draft = markSent(draft, "A", draft.exercises.A.revision);
		assert.equal(unsentCount(draft), 1);
		const { payloads, missing } = unsentExercises(draft, [info("A")]);
		assert.deepEqual(payloads, []);
		assert.deepEqual(missing, ["B"]);
	});

	test("the end time is now for a session being done, none for one typed in later", () => {
		// Local times: the session's day is the device's day, in every time zone the tests run in
		const at = (day: number, hours: number, minutes = 0) =>
			new Date(2026, 11, day, hours, minutes).toISOString();
		const now = new Date(at(7, 19, 30));
		assert.equal(
			sessionEndTime({ date_session: at(7, 18), started_at: null }, now),
			now.toISOString(),
		);
		// The guided start counts when there is one
		assert.equal(
			sessionEndTime(
				{ date_session: at(7, 8), started_at: at(7, 18, 30) },
				now,
			),
			now.toISOString(),
		);
		assert.equal(
			sessionEndTime({ date_session: at(5, 18), started_at: null }, now),
			null,
		);
		const limit = new Date(now.getTime() - LIVE_SESSION_MAX_MS).toISOString();
		assert.equal(
			sessionEndTime({ date_session: limit, started_at: null }, now),
			now.toISOString(),
		);
		assert.equal(
			sessionEndTime({ date_session: at(7, 20), started_at: null }, now),
			null,
			"dated after now",
		);
	});

	test("a session moved to another day gets no end time, even started a moment ago", () => {
		const at = (day: number, hours: number, minutes = 0) =>
			new Date(2026, 11, day, hours, minutes).toISOString();
		const now = new Date(at(7, 19, 30));
		// Guided today, then dated yesterday in the form before « Terminer »
		assert.equal(
			sessionEndTime(
				{ date_session: at(6, 18, 30), started_at: at(7, 18, 30) },
				now,
			),
			null,
		);
		// Typed in yesterday evening, finished after midnight
		assert.equal(
			sessionEndTime(
				{ date_session: at(6, 23, 30), started_at: null },
				new Date(at(7, 0, 30)),
			),
			null,
		);
	});
});
