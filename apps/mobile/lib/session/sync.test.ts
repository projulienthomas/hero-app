// Run with `npm test` (Node test runner). A session opened by the app: nothing written before its first
// set, then sent whatever the network does, without losing a set nor creating the session twice.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
	beginDraft,
	completeStep,
	createLocalDraft,
	currentIndex,
	draftSlots,
	finishDraft,
	hasUnsent,
	hasWork,
	isFinished,
	isInProgress,
	isKept,
	isSlotComplete,
	pickPlace,
	setExerciseFeel,
	skipStep,
	storePayloads,
	undoStep,
	unsentExercises,
	type ExercisePayload,
	type SessionDraft,
} from "./draft.ts";
import { isEmptySession, withLocalSessions } from "./local-sessions.ts";
import {
	entryForm,
	prefilledEntry,
	quickQueue,
	readEntryForm,
} from "./quick-routine.ts";
import {
	approximateMinutes,
	doneText,
	positionText,
	proposedCount,
} from "./session-text.ts";
import { buildSetQueue, type QueueSlot } from "./set-queue.ts";
import { createRunner, syncDraft, type SyncPort } from "./sync.ts";

const NOW = new Date("2026-05-04T10:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const queueSlot = (id: string, position: number): QueueSlot => ({
	id,
	movementId: `m-${id}`,
	position,
	supersetGroup: null,
	restSeconds: 60,
	unilateral: false,
	restPerSide: false,
	sets: [
		{ position: 1, restSeconds: null },
		{ position: 2, restSeconds: null },
	],
});
const queue = buildSetQueue([queueSlot("a", 1), queueSlot("b", 2)]);
const slots = ["a", "b"].map((id) => ({
	id,
	movement: { id: `m-${id}`, measure: "reps" as const },
	alternatives: [],
	finisher_kind: null,
}));

const open = () =>
	createLocalDraft(
		"session-1",
		{
			ownerId: "user",
			dayId: "day-1",
			programId: "program",
			label: "Jour A",
			placeId: null,
			isQuick: false,
		},
		NOW,
	);

let ids = 0;
const newId = () => `exercise-${++ids}`;

// What the screen does after each change (use-guided-session.ts)
const stored = (draft: SessionDraft) =>
	storePayloads(
		draft,
		unsentExercises(draft, draftSlots(slots, draft)).payloads,
		(slotId) => isSlotComplete(draft, queue, slotId),
	);
const doSet = (draft: SessionDraft, at = NOW) => {
	const next = completeStep(
		draft,
		queue,
		currentIndex(draft, queue),
		{ weight: 10, reps: 8 },
		at,
		newId,
	);
	return stored(isFinished(next, queue) ? finishDraft(next, queue, at) : next);
};

/** A server that keeps what it is sent, and a network that can fail before or after the write */
function server(initial: SessionDraft) {
	let draft: SessionDraft | null = initial;
	const sessions = new Map<string, { isDone: boolean }>();
	const exercises = new Map<string, ExercisePayload>();
	const calls: string[] = [];
	let network: "ok" | "down" | "lost" = "ok";
	const request = async (name: string, write: () => void) => {
		calls.push(name);
		if (network === "down") throw new Error("Network request failed");
		write();
		if (network === "lost") throw new Error("Network request failed");
	};
	const port: SyncPort = {
		read: () => draft,
		update: (change) => {
			if (draft) draft = change(draft);
		},
		drop: () => {
			draft = null;
		},
		createSession: (current) =>
			request("create", () => {
				if (!sessions.has(current.sessionId))
					sessions.set(current.sessionId, { isDone: false });
			}),
		sendExercise: (payload) =>
			request(`send ${payload.slotId}`, () => {
				exercises.set(payload.id, payload);
			}),
		closeSession: (current) =>
			request("close", () => {
				sessions.set(current.sessionId, { isDone: true });
			}),
		deleteSession: () =>
			request("delete", () => {
				sessions.clear();
				exercises.clear();
			}),
	};
	return {
		port,
		sessions,
		exercises,
		calls,
		setNetwork: (state: typeof network) => {
			network = state;
		},
		change: port.update,
		get draft() {
			return draft;
		},
	};
}

describe("a session opened by the app", () => {
	test("looking at it, choosing a place and « Commencer » write nothing", async () => {
		const draft = beginDraft(pickPlace(open(), "place", true), later(3));
		assert.equal(hasWork(draft), false);
		assert.equal(isKept(draft), false);
		assert.equal(draft.session?.placeId, "place");
		assert.equal(draft.session?.dateSession, later(3).toISOString());
		const { port, calls } = server(draft);
		await syncDraft(port);
		assert.deepEqual(calls, []);
	});

	test("a session whose every set was skipped is not kept either", async () => {
		let draft = open();
		for (const _ of queue)
			draft = skipStep(draft, queue, currentIndex(draft, queue), NOW);
		draft = finishDraft(draft, queue, NOW);
		assert.equal(isKept(draft), false);
		const { port, calls } = server(draft);
		await syncDraft(port);
		assert.deepEqual(calls, []);
	});

	test("the first set creates it; an exercise leaves once its sets are done; the last set ends it", async () => {
		const remote = server(doSet(open()));
		await syncDraft(remote.port);
		assert.deepEqual(remote.calls, ["create"]);
		assert.equal(isInProgress(remote.draft!), true);
		remote.change(doSet);
		await syncDraft(remote.port);
		assert.deepEqual(remote.calls, ["create", "send a"]);
		remote.change(doSet);
		remote.change((draft) => doSet(draft, later(20)));
		assert.equal(remote.draft!.finishedAt, later(20).toISOString());
		await syncDraft(remote.port);
		assert.deepEqual(remote.calls, ["create", "send a", "send b", "close"]);
		assert.equal(isKept(remote.draft!), false);
		assert.equal(remote.sessions.get("session-1")?.isDone, true);
	});

	test("the whole session offline, then the network back: everything arrives, once", async () => {
		const remote = server(open());
		remote.setNetwork("down");
		for (const _ of queue) {
			remote.change(doSet);
			await assert.rejects(syncDraft(remote.port));
		}
		assert.equal(remote.sessions.size, 0);
		assert.equal(isKept(remote.draft!), true);
		// The app was killed meanwhile: the draft is read back from its JSON
		const reopened = server(JSON.parse(JSON.stringify(remote.draft)));
		await syncDraft(reopened.port);
		assert.equal(reopened.sessions.size, 1);
		assert.equal(reopened.exercises.size, 2);
		assert.equal(
			[...reopened.exercises.values()].flatMap((e) => e.sets).length,
			4,
		);
		assert.equal(hasUnsent(reopened.draft!), false);
	});

	test("answers lost at every step: tried again, nothing is written twice", async () => {
		const remote = server(open());
		for (const _ of queue) remote.change(doSet);
		// Each write reaches the server, its answer does not: tried again from the same step
		for (let step = 0; step < 4; step++) {
			remote.setNetwork("lost");
			await assert.rejects(syncDraft(remote.port));
			await assert.rejects(syncDraft(remote.port));
			remote.setNetwork("ok");
			// Only this step goes through, then the network is lost again
			const { port } = remote;
			let answered = false;
			const once: SyncPort = {
				...port,
				read: () => (answered ? null : port.read()),
				update: (change) => {
					answered = true;
					port.update(change);
				},
			};
			await syncDraft(once);
		}
		assert.equal(remote.sessions.size, 1);
		assert.equal(remote.exercises.size, 2);
		assert.equal(remote.draft!.closed, true);
	});

	test("a set corrected while its exercise is being sent is sent again", async () => {
		const remote = server(doSet(doSet(open())));
		const { port } = remote;
		await syncDraft({
			...port,
			sendExercise: async (payload) => {
				await port.sendExercise(payload);
				if (payload.revision === 2)
					remote.change((draft) =>
						stored(
							completeStep(
								draft,
								queue,
								0,
								{ weight: 12, reps: 6 },
								NOW,
								newId,
							),
						),
					);
			},
		});
		const [sent] = [...remote.exercises.values()];
		assert.equal(remote.exercises.size, 1);
		assert.deepEqual(
			sent.sets.map((set) => set.weight),
			[12, 10],
		);
	});

	test("finished early: the sets done are kept, a feel noted after the end is sent again", async () => {
		const remote = server(stored(finishDraft(doSet(open()), queue, later(5))));
		await syncDraft(remote.port);
		assert.deepEqual(remote.calls, ["create", "send a", "close"]);
		remote.change((draft) =>
			stored(
				setExerciseFeel(
					draft,
					"a",
					{ effort: 4, feel: { level: "ok" } },
					later(6),
				),
			),
		);
		assert.equal(isKept(remote.draft!), true);
		await syncDraft(remote.port);
		const [sent] = [...remote.exercises.values()];
		assert.equal(sent.effort, 4);
		assert.equal(remote.sessions.size, 1);
	});

	test("abandoned: deleted from the server, offline too, once it answers", async () => {
		const remote = server(doSet(doSet(open())));
		await syncDraft(remote.port);
		remote.change((draft) => ({ ...draft, discarded: true }));
		remote.setNetwork("down");
		await assert.rejects(syncDraft(remote.port));
		assert.equal(isKept(remote.draft!), true);
		remote.setNetwork("ok");
		await syncDraft(remote.port);
		assert.equal(remote.sessions.size, 0);
		assert.equal(remote.draft, null);
	});

	test("two sends never run at once; one asked meanwhile runs after", async () => {
		let running = 0;
		let runs = 0;
		const run = createRunner(async () => {
			running += 1;
			runs += 1;
			assert.equal(running, 1);
			await new Promise((resolve) => setTimeout(resolve, 5));
			running -= 1;
		});
		await Promise.all([run(), run(), run()]);
		assert.equal(runs, 2);
		await run();
		assert.equal(runs, 3);
	});
});

describe("the sessions of the phone over those of the server", () => {
	const row = {
		id: "session-1",
		program_day_id: "day-1",
		date_session: NOW.toISOString(),
		ended_at: null,
		is_done: false,
		label: "Jour A",
	};
	const day = "2026-05-04";

	test("one only looked at is not there; started, it is in progress; finished, it is done", () => {
		const looked = open();
		assert.deepEqual(withLocalSessions([], [looked], day, day), []);
		const [started] = withLocalSessions([], [doSet(looked)], day, day);
		assert.equal(started.is_done, false);
		assert.equal(started.program_day_id, "day-1");
		const ended = finishDraft(doSet(looked), queue, NOW);
		assert.equal(withLocalSessions([], [ended], day, day)[0].is_done, true);
		// Already on the server: the same row, not a second one
		const merged = withLocalSessions([row], [ended], day, day);
		assert.equal(merged.length, 1);
		assert.equal(merged[0].is_done, true);
		assert.deepEqual(
			withLocalSessions([row], [{ ...ended, discarded: true }], day, day),
			[],
		);
		assert.deepEqual(
			withLocalSessions([], [ended], "2026-05-06", "2026-05-07"),
			[],
		);
	});

	test("opened, then left without an exercise: not in progress", () => {
		const empty = { ...row, logged_exercises: [{ count: 0 }] };
		assert.equal(isEmptySession(empty, []), true);
		assert.equal(isEmptySession(empty, [doSet(open())]), false);
		assert.equal(isEmptySession({ ...empty, is_done: true }, []), false);
		assert.equal(
			isEmptySession({ ...empty, logged_exercises: [{ count: 1 }] }, []),
			false,
		);
	});
});

describe("« Routine express » as steps", () => {
	const quick = quickQueue([
		{ id: "a", movementId: "m-a", measure: "reps" },
		{ id: "b", movementId: "m-b", measure: "duration" },
	]);

	test("an exercise done can be taken back until the server has it", () => {
		const done = completeStep(
			open(),
			quick,
			0,
			{ weight: 0, reps: 0 },
			NOW,
			newId,
		);
		assert.equal(done.rest, null);
		assert.equal(currentIndex(done, quick), 1);
		assert.equal(hasWork(undoStep(done, quick, 0, NOW)), false);
		const sent = {
			...done,
			exercises: { a: { ...done.exercises.a, sentRevision: 1 } },
		};
		assert.equal(undoStep(sent, quick, 0, NOW), sent);
	});

	test("the form of what was done: read back, checked, each set kept when only the load changes", () => {
		const before = prefilledEntry({
			id: "a",
			movementId: "m-a",
			measure: "reps",
			set_prescriptions: [
				{ rep_min: 8, rep_max: 12 },
				{ rep_min: 6, rep_max: 8 },
			],
		});
		const form = entryForm(before);
		const movement = { measure: "reps" as const, noLoad: false };
		assert.deepEqual(
			readEntryForm({ ...form, weight: "12,5" }, before, movement).entry,
			{ ...before, weight: 12.5 },
		);
		assert.deepEqual(
			readEntryForm(
				{ ...form, setCount: "3" },
				before,
				movement,
			).entry?.sets.map((set) => set.value),
			[8, 8, 8],
		);
		assert.match(
			readEntryForm({ ...form, value: "" }, before, movement).problem ?? "",
			/nombre de reps/,
		);
		assert.match(
			readEntryForm({ ...form, setCount: "0" }, before, movement).problem ?? "",
			/entier de 1 à 20/,
		);
	});
});

describe("the words of the session", () => {
	test("where the lifter is", () => {
		assert.equal(
			positionText(queue, queue[2], false),
			"Exercice 2 sur 2 · série 1 sur 2",
		);
		const single = buildSetQueue([{ ...queueSlot("a", 1), unilateral: true }]);
		assert.equal(
			positionText(single, single[3], false),
			"Série 2 sur 2 · côté droit",
		);
		assert.equal(positionText(queue, queue[0], true), "Exercice 1 sur 2");
	});

	test("the time it takes", () => {
		const slot = {
			set_prescriptions: [
				{ rep_min: 60, rep_max: 60 },
				{ rep_min: 60, rep_max: 60 },
			],
			rest_seconds: 60,
			measure: "duration" as const,
			unilateral: false,
		};
		assert.equal(approximateMinutes([slot], { rests: true }), 3);
		assert.equal(approximateMinutes([slot], { rests: false }), 2);
		assert.equal(
			approximateMinutes([{ ...slot, unilateral: true }], { rests: false }),
			4,
		);
		// Past ten minutes, by steps of five
		assert.equal(
			approximateMinutes([slot, slot, slot, slot], { rests: true }),
			15,
		);
	});

	test("the reps proposed never claim more than what was asked", () => {
		const range = { repMin: 8, repMax: 12 };
		assert.equal(
			proposedCount({ ...range, reason: "calibration" }, null, null),
			8,
		);
		assert.equal(proposedCount({ ...range, reason: "repeat" }, null, 10), 10);
		assert.equal(proposedCount({ ...range, reason: "increase" }, null, 12), 8);
		assert.equal(proposedCount({ ...range, reason: "repeat" }, null, 5), 8);
		assert.equal(proposedCount(null, { rep_min: 5, rep_max: 6 }, null), 5);
		assert.equal(proposedCount(null, null, 9), 9);
		assert.equal(proposedCount(null, null, null), null);
	});

	test("what was done", () => {
		const text = (finishedAt: Date) =>
			doneText({
				exercises: 2,
				sets: 1,
				startedAt: NOW.toISOString(),
				finishedAt: finishedAt.toISOString(),
			});
		assert.equal(text(later(24)), "2 exercices · 1 série · 24 min");
		// Taken up the next day
		assert.equal(text(later(20 * 60)), "2 exercices · 1 série");
	});
});
