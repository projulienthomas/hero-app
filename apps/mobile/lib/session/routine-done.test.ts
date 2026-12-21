// Run with `npm test` (Node test runner). « Fait comme prévu »: one tap, one session, nothing invented,
// and it can be taken back whatever the network does.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { ActiveDay } from "../pathway/model.ts";
import {
	hasUnsent,
	isInProgress,
	isKept,
	parseDraft,
	type SessionDraft,
} from "./draft.ts";
import { withLocalSessions } from "./local-sessions.ts";
import {
	asPlannedDraft,
	isRoutineSession,
	nextRoutineId,
	REPEAT_AFTER_MS,
	routineSessionId,
	routineState,
	type RoutineRow,
} from "./routine-done.ts";
import { syncDraft, type SyncPort } from "./sync.ts";

const DAY = "3f2b8c1e-5d47-4a9b-8e21-0c6f7a1d2b34";
// Local times: the days of the app are the phone's
const at = (day: number, hour: number, minute = 0) =>
	new Date(2026, 4, day, hour, minute);

const row = (id: string, date: Date, over: Partial<RoutineRow> = {}) => ({
	id,
	program_day_id: DAY,
	date_session: date.toISOString(),
	ended_at: null,
	is_done: true,
	exercise_count: 1,
	...over,
});
const active: ActiveDay = {
	id: DAY,
	name: "Routine A",
	programId: "program",
	programName: "Programme",
	cadence: "per_day",
	count: 3,
	minGapHours: null,
	activeSince: null,
};
const state = (over: Partial<Parameters<typeof routineState>[0]> = {}) =>
	routineState({
		day: { id: DAY, isQuick: true, changedAt: at(1, 8).toISOString() },
		active,
		sessions: [row("earlier", at(3, 9))],
		watchHolds: false,
		needsVariant: false,
		now: at(4, 10),
		...over,
	});

describe("when one tap is enough", () => {
	test("a routine already done, unchanged since", () => {
		assert.deepEqual(state(), {
			last: null,
			action: { kind: "confirm" },
			changesAt: null,
		});
	});

	test("otherwise it is opened first, and says why", () => {
		const reason = (over: Parameters<typeof state>[0]) => {
			const { action } = state(over);
			return action.kind === "look" ? action.reason : action.kind;
		};
		assert.equal(reason({ sessions: [] }), "first");
		// Opened then left is not done
		assert.equal(
			reason({ sessions: [row("left", at(3, 9), { is_done: false })] }),
			"first",
		);
		const day = { id: DAY, isQuick: true, changedAt: at(3, 20).toISOString() };
		assert.equal(reason({ day }), "changed");
		assert.equal(reason({ day: { ...day, isQuick: false } }), "guided");
		assert.equal(reason({ active: null }), "inactive");
		assert.equal(reason({ watchHolds: true }), "watch");
		assert.equal(reason({ needsVariant: true }), "variant");
	});

	test("a watch rule comes before everything the tap would hide", () => {
		const { action } = state({ watchHolds: true, sessions: [] });
		assert.deepEqual(action, { kind: "look", reason: "watch" });
	});

	test("one started today is taken up, not noted beside it", () => {
		const sessions = [
			row("earlier", at(3, 9)),
			row("open", at(4, 9), { is_done: false }),
		];
		assert.deepEqual(state({ sessions }).action, {
			kind: "resume",
			sessionId: "open",
		});
	});

	test("just noted: not offered again at once, then for the next time of the day", () => {
		const id = routineSessionId(DAY, "2026-05-04", 0);
		const noted = row(id, at(4, 10), { exercise_count: 0 });
		const sessions = [row("earlier", at(3, 9)), noted];
		const after = state({ sessions, now: at(4, 10, 1) });
		assert.deepEqual(after, {
			last: { sessionId: id, at: at(4, 10).getTime(), canUndo: true },
			action: { kind: "done" },
			changesAt: at(4, 10).getTime() + REPEAT_AFTER_MS,
		});
		const next = state({ sessions, now: at(4, 13) });
		assert.equal(next.action.kind, "confirm");
		assert.equal(next.last?.sessionId, id);
		// A minimum delay is longer: it is what is waited for
		const waiting = state({
			sessions,
			active: { ...active, minGapHours: 2 },
			now: at(4, 11),
		});
		assert.deepEqual(waiting.action, {
			kind: "wait",
			until: at(4, 12).getTime(),
		});
		// As often as planned
		const full = state({
			sessions,
			active: { ...active, count: 1 },
			now: at(4, 20),
		});
		assert.equal(full.action.kind, "done");
	});

	test("only what the tap wrote is taken back", () => {
		const id = routineSessionId(DAY, "2026-05-04", 0);
		const canUndo = (session: RoutineRow) =>
			state({ sessions: [session], now: at(4, 12) }).last?.canUndo;
		assert.equal(canUndo(row(id, at(4, 9), { exercise_count: 0 })), true);
		assert.equal(canUndo(row(id, at(4, 9))), false);
		assert.equal(canUndo(row("run", at(4, 9), { exercise_count: 0 })), false);
	});
});

describe("the id of an occurrence", () => {
	test("the same for the same day, date and time of the day; a valid uuid", () => {
		const id = routineSessionId(DAY, "2026-05-04", 0);
		assert.equal(id, routineSessionId(DAY, "2026-05-04", 0));
		assert.match(
			id,
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
		const ids = ["2026-05-04", "2026-05-05"].flatMap((date) =>
			[0, 1, 2].map((n) => routineSessionId(DAY, date, n)),
		);
		assert.equal(new Set(ids).size, 6);
		assert.equal(isRoutineSession(id, DAY), true);
		assert.equal(isRoutineSession(DAY, DAY), false);
	});

	test("one taken back does not make the next one land on another", () => {
		const id = (n: number) => routineSessionId(DAY, "2026-05-04", n);
		assert.equal(nextRoutineId(DAY, "2026-05-04", new Set()), id(0));
		assert.equal(nextRoutineId(DAY, "2026-05-04", new Set([id(1)])), id(0));
		assert.equal(
			nextRoutineId(DAY, "2026-05-04", new Set([id(0), id(1)])),
			id(2),
		);
	});
});

describe("what is written", () => {
	const noted = () =>
		asPlannedDraft(
			routineSessionId(DAY, "2026-05-04", 0),
			{
				ownerId: "user",
				dayId: DAY,
				programId: "program",
				label: "Routine A",
				placeId: null,
				isQuick: true,
			},
			at(4, 10),
		);

	/** The phone, and the calls the server got; `fail`: the write is done, its answer is lost */
	function phone(initial: SessionDraft) {
		let draft: SessionDraft | null = initial;
		const calls: string[] = [];
		const rows = new Set<string>();
		const net = { fail: false };
		const call = async (name: string, write: () => void) => {
			calls.push(name);
			write();
			if (net.fail) throw new Error("Network request failed");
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
				call("create", () => rows.add(current.sessionId)),
			sendExercise: () => call("exercise", () => {}),
			closeSession: () => call("close", () => {}),
			deleteSession: () => call("delete", () => rows.clear()),
		};
		return { port, calls, rows, net, read: () => draft };
	}

	test("one write: no set, no exercise, no separate end", async () => {
		const draft = noted();
		assert.deepEqual([draft.sets, draft.exercises], [{}, {}]);
		assert.equal(isInProgress(draft), false);
		const { port, calls, read } = phone(draft);
		await syncDraft(port);
		assert.deepEqual(calls, ["create"]);
		assert.equal(isKept(read()!), false);
	});

	test("kept through a kill, sent again after a lost answer, still one session", async () => {
		const draft = parseDraft(JSON.parse(JSON.stringify(noted())))!;
		assert.equal(isKept(draft), true);
		assert.equal(hasUnsent(draft), true);
		const { port, rows, net } = phone(draft);
		net.fail = true;
		await assert.rejects(syncDraft(port));
		net.fail = false;
		await syncDraft(port);
		assert.equal(rows.size, 1);
	});

	test("taken back before or after it was sent: nothing is left", async () => {
		const { port, rows, net, read } = phone(noted());
		net.fail = true;
		await assert.rejects(syncDraft(port));
		port.update((draft) => ({ ...draft, discarded: true }));
		assert.deepEqual(
			withLocalSessions([], [read()!], "2026-05-04", "2026-05-04"),
			[],
		);
		net.fail = false;
		await syncDraft(port);
		assert.equal(rows.size, 0);
		assert.equal(read(), null);
	});

	test("it shows as done at once, with no exercise", () => {
		const [shown] = withLocalSessions(
			[],
			[noted()],
			"2026-05-04",
			"2026-05-04",
		);
		assert.equal(shown.is_done, true);
		assert.equal(shown.exercise_count, 0);
	});
});
