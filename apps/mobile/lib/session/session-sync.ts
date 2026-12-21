// Sends the sessions of this phone (sync.ts) with the app's client, whatever screen is shown: the
// guided session asks after each change, components/resume-guided-session.tsx at launch, when the app
// comes back and while something is left to send.
import { useSyncExternalStore } from "react";

import { supabase } from "@/config/supabase";
import { errorMessage } from "@/lib/errors";
import {
	queryClient,
	queryKeys,
	unwrap,
	unwrapMaybe,
} from "@/lib/queries/client";
import { saveExercise } from "@/lib/queries/exercises";
import type { SessionRangeItem, Trophy } from "@/lib/queries/types";

import { hasUnsent, hasWork, type SessionDraft } from "./draft";
import {
	allDrafts,
	clearDraft,
	getDraft,
	putDraft,
	subscribeDrafts,
	updateDraft,
} from "./draft-storage";
import { withLocalSessions } from "./local-sessions";
import { scheduleRestNotification } from "./rest-notification";
import { sessionEndTime } from "./session-end";
import { AS_PLANNED_NOTE } from "./routine-done";
import { createRunner, SessionGoneError, syncDraft } from "./sync";

// A poor connection can leave a request hanging: give up so the next change or foreground retries.
// A late success is harmless, every write is idempotent on an id chosen here.
const SEND_TIMEOUT_MS = 15_000;

export function withTimeout<T>(promise: PromiseLike<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error("Pas de réponse du serveur")),
			SEND_TIMEOUT_MS,
		);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}

export type SyncStatus = {
	/** Why the last try failed, in French; null once everything went through */
	error: string | null;
	/** The session was deleted on the server */
	isGone: boolean;
	/** The trophies its exercises unlocked */
	trophies: Trophy[];
};

const IDLE: SyncStatus = { error: null, isGone: false, trophies: [] };
const statuses = new Map<string, SyncStatus>();
const listeners = new Set<() => void>();

function setStatus(sessionId: string, changes: Partial<SyncStatus>) {
	statuses.set(sessionId, { ...syncStatus(sessionId), ...changes });
	for (const listener of [...listeners]) listener();
}

export function syncStatus(sessionId: string): SyncStatus {
	return statuses.get(sessionId) ?? IDLE;
}

export function useSyncStatus(sessionId: string): SyncStatus {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		() => syncStatus(sessionId),
	);
}

// The error codes of Postgres for a row that points to one deleted since (a day, a slot, a place)
const isBrokenLink = (error: unknown) =>
	["23503", "23514"].includes((error as { code?: string } | null)?.code ?? "");

async function createSession(draft: SessionDraft) {
	const session = draft.session;
	if (!session) return;
	// The body weight starts from the last one noted, editable on the session screen. Nothing was
	// weighed for « Fait comme prévu »: 0, not noted.
	const last = draft.asPlanned
		? null
		: unwrapMaybe<{ body_weight: number }>(
				await withTimeout(
					supabase
						.from("sessions")
						.select("body_weight")
						.neq("id", draft.sessionId)
						.gt("body_weight", 0)
						.order("date_session", { ascending: false })
						.limit(1)
						.maybeSingle(),
				),
			);
	const insert = async (links: boolean) =>
		unwrap(
			await withTimeout(
				supabase.from("sessions").upsert(
					{
						id: draft.sessionId,
						owner_id: session.ownerId,
						date_session: session.dateSession,
						// When it was noted is known, not when it began
						started_at: draft.asPlanned ? null : draft.startedAt,
						program_day_id: links ? session.dayId : null,
						label: session.label,
						body_weight: last?.body_weight ?? 0,
						place_id: links ? session.placeId : null,
						...(draft.asPlanned
							? { is_done: true, comment: AS_PLANNED_NOTE }
							: {}),
					},
					// Already written by a try whose answer was lost: left as it is
					{ onConflict: "id", ignoreDuplicates: true },
				),
			),
		);
	try {
		await insert(true);
	} catch (error) {
		// Its day or its place was deleted meanwhile: the sets are worth more than the link
		if (!isBrokenLink(error)) throw error;
		await insert(false);
	}
}

async function readSession(sessionId: string) {
	return unwrapMaybe<{ date_session: string; started_at: string | null }>(
		await withTimeout(
			supabase
				.from("sessions")
				.select("date_session, started_at")
				.eq("id", sessionId)
				.maybeSingle(),
		),
	);
}

const portOf = (sessionId: string, onWritten: () => void) => ({
	read: () => getDraft(sessionId),
	update: (change: (draft: SessionDraft) => SessionDraft) =>
		updateDraft(sessionId, change),
	drop: () => {
		clearDraft(sessionId);
	},
	createSession: async (draft: SessionDraft) => {
		await createSession(draft);
		onWritten();
	},
	sendExercise: async (
		payload: Parameters<Parameters<typeof syncDraft>[0]["sendExercise"]>[0],
	) => {
		const send = (slotId: string | null) =>
			withTimeout(
				saveExercise({
					id: payload.id,
					movementId: payload.movementId,
					slotId,
					sessionId,
					comment: "",
					effort: payload.effort,
					feel: payload.feel,
					sets: payload.sets,
				}),
			);
		let result;
		try {
			result = await send(payload.slotId);
		} catch (error) {
			if (!isBrokenLink(error)) throw error;
			if (!(await readSession(sessionId))) throw new SessionGoneError();
			// The exercise left the program meanwhile: its sets are kept without it
			result = await send(null);
		}
		onWritten();
		setStatus(sessionId, {
			trophies: [...syncStatus(sessionId).trophies, ...result.new_trophies],
		});
	},
	closeSession: async (draft: SessionDraft) => {
		const row = await readSession(sessionId);
		if (!row) throw new SessionGoneError();
		const startedAt = row.started_at ?? draft.startedAt;
		const endedAt = sessionEndTime(
			{ date_session: row.date_session, started_at: startedAt },
			new Date(draft.finishedAt ?? draft.updatedAt),
		);
		unwrap(
			await withTimeout(
				supabase
					.from("sessions")
					.update({
						is_done: true,
						started_at: startedAt,
						...(endedAt ? { ended_at: endedAt } : {}),
					})
					.eq("id", sessionId),
			),
		);
		onWritten();
	},
	deleteSession: async () => {
		unwrap(
			await withTimeout(supabase.from("sessions").delete().eq("id", sessionId)),
		);
		onWritten();
	},
});

const runners = new Map<string, () => Promise<void>>();

function runnerOf(sessionId: string) {
	const existing = runners.get(sessionId);
	if (existing) return existing;
	const runner = createRunner(async () => {
		let hasWritten = false;
		try {
			await syncDraft(
				portOf(sessionId, () => {
					hasWritten = true;
				}),
			);
			if (syncStatus(sessionId).error) setStatus(sessionId, { error: null });
		} catch (error) {
			if (error instanceof SessionGoneError) {
				scheduleRestNotification(null, null);
				await clearDraft(sessionId);
				setStatus(sessionId, { isGone: true });
			} else {
				setStatus(sessionId, {
					error: errorMessage(error, "L’envoi a échoué."),
				});
			}
		} finally {
			// Once at the end: the lists read the session as it is now, not halfway
			if (hasWritten)
				for (const queryKey of [
					queryKeys.sessions,
					queryKeys.exercises,
					queryKeys.trophies,
				])
					queryClient.invalidateQueries({ queryKey });
		}
	});
	runners.set(sessionId, runner);
	return runner;
}

/** Sends what this session has to send; never rejects, the failure is in its status */
export function syncSession(sessionId: string): Promise<void> {
	return runnerOf(sessionId)();
}

/** Every session of the phone with something to send */
export function syncAll() {
	for (const draft of allDrafts())
		if (needsSync(draft)) syncSession(draft.sessionId);
}

export function needsSync(draft: SessionDraft): boolean {
	return (
		Boolean(draft.discarded) ||
		(hasWork(draft) && (Boolean(draft.pending) || hasUnsent(draft)))
	);
}

/** Drops a session's draft, with its rest, the notification and the Live Activity when it has one */
export async function dropDraft(sessionId: string) {
	if (getDraft(sessionId)?.rest) scheduleRestNotification(null, null);
	await clearDraft(sessionId);
}

/**
 * Abandons a session: one the app opened is deleted, here at once and on the server as soon as it
 * answers. One that was there before keeps what it holds, and only loses what was not sent.
 */
export async function abandonSession(sessionId: string) {
	const draft = getDraft(sessionId);
	if (!draft) return;
	scheduleRestNotification(null, null);
	if (!draft.session || !hasWork(draft)) {
		await clearDraft(sessionId);
		return;
	}
	putDraft({ ...draft, discarded: true, rest: null });
	syncSession(sessionId);
}

// A session started, finished or abandoned here shows at once in the lists already read, before the
// server knows it
let shown = "";
subscribeDrafts(() => {
	const drafts = allDrafts();
	const next = drafts
		.filter((draft) => hasWork(draft) || draft.discarded)
		.map((d) => `${d.sessionId}:${d.finishedAt ?? ""}:${d.discarded ?? ""}`)
		.sort()
		.join();
	if (next === shown) return;
	shown = next;
	const ranges = queryClient
		.getQueryCache()
		.findAll({ queryKey: [...queryKeys.sessions, "range"] });
	for (const range of ranges) {
		const [, , from, to] = range.queryKey as string[];
		queryClient.setQueryData<SessionRangeItem[]>(
			range.queryKey,
			(rows) => rows && withLocalSessions(rows, drafts, from, to),
		);
	}
});
