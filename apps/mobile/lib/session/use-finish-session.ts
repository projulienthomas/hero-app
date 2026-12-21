// Finishing a session from its own screen (session/[id]): the sets a guided session left on the phone are
// sent first (session-sync.ts), then the session is marked done with its end time, and its draft and
// rest are dropped. Nothing is marked done while a set is left on the phone, unless the user chose to
// finish without it (ADR-0002). A guided session ends by itself, through its draft.
import { useUpdateSession } from "@/lib/queries/sessions";
import type { Session, Slot, Trophy } from "@/lib/queries/types";

import {
	draftSlots,
	hasUnsentSets,
	lacksPayload,
	storePayloads,
	unsentCount,
	unsentExercises,
} from "./draft";
import { getDraft, loadDraft, updateDraft } from "./draft-storage";
import { sessionEndTime } from "./session-end";
import { dropDraft, syncSession, syncStatus } from "./session-sync";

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
	const updateSession = useUpdateSession();

	/**
	 * Sends what a guided session draft of this session still holds, then marks the session done, with the
	 * given fields, and drops the draft. The end time counts from the date saved with it: a session moved to
	 * another day gets none. `withoutUnsent`: the user chose to finish without the sets that could not be
	 * sent (they are lost). `slots`: the session's day, null when it is not loaded.
	 */
	const finish = async (input: {
		session: Pick<Session, "id" | "date_session" | "started_at">;
		slots: Slot[] | null;
		changes?: Parameters<typeof updateSession.mutateAsync>[0]["changes"];
		withoutUnsent?: boolean;
	}): Promise<FinishResult> => {
		const sessionId = input.session.id;
		const draft = await loadDraft(sessionId);
		if (draft && hasUnsentSets(draft) && !input.withoutUnsent) {
			// A draft of an older build does not hold what it has to send: the program tells
			if (lacksPayload(draft)) {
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
				if (missing.length > 0) {
					return {
						ok: false,
						unsent: missing.length,
						reason: "Un exercice n’est plus dans le programme de cette séance.",
					};
				}
				updateDraft(sessionId, (current) =>
					storePayloads(current, payloads, () => true),
				);
			}
			// The exercises left halfway go too
			updateDraft(sessionId, (current) =>
				storePayloads(
					current,
					Object.values(current.payloads ?? {}),
					() => true,
				),
			);
			await syncSession(sessionId);
			const left = getDraft(sessionId);
			if (left && hasUnsentSets(left)) {
				return {
					ok: false,
					unsent: unsentCount(left),
					reason: syncStatus(sessionId).error ?? "L’envoi a échoué.",
				};
			}
		}
		const changes = input.changes ?? {};
		const endedAt = sessionEndTime(
			{
				date_session: changes.date_session ?? input.session.date_session,
				started_at: input.session.started_at,
			},
			new Date(),
		);
		await updateSession.mutateAsync({
			id: sessionId,
			changes: {
				...changes,
				is_done: true,
				...(endedAt ? { ended_at: endedAt } : {}),
			},
		});
		await dropDraft(sessionId);
		return { ok: true, newTrophies: syncStatus(sessionId).trophies };
	};

	return { finish };
}
