// Finishing a session, from the guided session or from the session screen: the sets a guided session
// draft still holds are sent first (save_exercise, idempotent on the ids the draft chose), then the
// session is marked done with its end time, and the draft, its rest, the rest notification and its Live
// Activity are dropped. Nothing is marked done while a set is left on the phone, unless the user chose
// to finish without it (ADR-0002).
import { errorMessage } from "@/lib/errors";
import { useSaveExercise } from "@/lib/queries/exercises";
import { useUpdateSession } from "@/lib/queries/sessions";
import type { Session, Slot, Trophy } from "@/lib/queries/types";

import {
	hasUnsent,
	markSent,
	unsentCount,
	unsentExercises,
	type DraftSlot,
	type ExercisePayload,
	type SessionDraft,
} from "./draft";
import {
	clearDraft,
	loadActiveDraft,
	loadDraft,
	saveDraft,
} from "./draft-storage";
import { scheduleRestNotification } from "./rest-notification";
import { sessionEndTime } from "./session-end";

// A poor connection can leave a request hanging: give up so the next change or foreground retries.
// A late success is harmless, the write is idempotent on the logged exercise id.
export const SEND_TIMEOUT_MS = 15_000;

export function withTimeout<T>(promise: Promise<T>): Promise<T> {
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

/** The slots of a session's day as the draft needs them, with the alternatives swapped in the draft */
export function draftSlots(slots: Slot[], draft: SessionDraft): DraftSlot[] {
	return slots.map((slot) => {
		const swapped = draft.swaps?.[slot.id];
		const movement =
			slot.alternatives.find((a) => a.movement.id === swapped)?.movement ??
			slot.movement;
		return {
			id: slot.id,
			movementId: movement.id,
			measure: movement.measure,
			finisherKind: slot.finisher_kind,
		};
	});
}

/** Drops a session's draft; its rest, notification and Live Activity too when it is the one running */
export async function dropDraft(sessionId: string) {
	const active = await loadActiveDraft();
	if (active?.sessionId === sessionId) scheduleRestNotification(null, null);
	await clearDraft(sessionId);
}

export type FinishResult =
	| { ok: true; newTrophies: Trophy[] }
	| {
			ok: false;
			/** Exercises of the guided session still on the phone */
			unsent: number;
			/** Why they could not be sent, in French */
			reason: string;
	  };

export function useFinishSession() {
	const saveExercise = useSaveExercise();
	const updateSession = useUpdateSession();

	/** Sends one exercise of a guided session draft; resolves with the trophies it unlocked */
	const sendExercise = async (
		sessionId: string,
		payload: ExercisePayload,
	): Promise<Trophy[]> => {
		const result = await withTimeout(
			saveExercise.mutateAsync({
				id: payload.id,
				movementId: payload.movementId,
				slotId: payload.slotId,
				sessionId,
				comment: "",
				effort: payload.effort,
				feel: payload.feel,
				sets: payload.sets,
			}),
		);
		return result.new_trophies;
	};

	/**
	 * Marks the session done at its end time (sessionEndTime), with the given fields: from the date
	 * saved with it when there is one, so a session moved to another day gets no end time today
	 */
	const markDone = async (
		session: Pick<Session, "id" | "date_session" | "started_at">,
		changes: Parameters<typeof updateSession.mutateAsync>[0]["changes"] = {},
	) => {
		const endedAt = sessionEndTime(
			{
				date_session: changes.date_session ?? session.date_session,
				started_at: session.started_at,
			},
			new Date(),
		);
		await updateSession.mutateAsync({
			id: session.id,
			changes: {
				...changes,
				is_done: true,
				...(endedAt ? { ended_at: endedAt } : {}),
			},
		});
	};

	/**
	 * From the session screen: sends what a guided session draft of this session still holds, then marks
	 * the session done and drops the draft. `withoutUnsent`: the user chose to finish without the sets
	 * that could not be sent (they are lost). `slots`: the session's day, null when it is not loaded.
	 */
	const finish = async (input: {
		session: Pick<Session, "id" | "date_session" | "started_at">;
		slots: Slot[] | null;
		changes?: Parameters<typeof markDone>[1];
		withoutUnsent?: boolean;
	}): Promise<FinishResult> => {
		const sessionId = input.session.id;
		let draft = await loadDraft(sessionId);
		const newTrophies: Trophy[] = [];
		if (draft && hasUnsent(draft) && !input.withoutUnsent) {
			if (!input.slots) {
				return {
					ok: false,
					unsent: unsentCount(draft),
					reason:
						"Le programme de cette séance n’est pas chargé sur le téléphone.",
				};
			}
			const { payloads, missing } = unsentExercises(
				draft,
				draftSlots(input.slots, draft),
			);
			try {
				for (const payload of payloads) {
					newTrophies.push(...(await sendExercise(sessionId, payload)));
					draft = markSent(draft, payload.slotId, payload.revision);
					// Kept as it goes: an exercise confirmed is not sent again after a failure
					await saveDraft(draft).catch(() => {});
				}
			} catch (error) {
				return {
					ok: false,
					unsent: unsentCount(draft),
					reason: errorMessage(error, "L’envoi a échoué."),
				};
			}
			if (missing.length > 0) {
				return {
					ok: false,
					unsent: missing.length,
					reason: "Un exercice n’est plus dans le programme de cette séance.",
				};
			}
		}
		await markDone(input.session, input.changes);
		await dropDraft(sessionId);
		return { ok: true, newTrophies };
	};

	return { sendExercise, markDone, finish };
}
