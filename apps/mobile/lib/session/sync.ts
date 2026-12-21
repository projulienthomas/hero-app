// Sends a session from its draft, step by step: the session itself, each exercise whose sets are done,
// then its end. Every step is idempotent on an id chosen by the app and marked in the draft once
// confirmed, so a lost answer, a kill or two retries never lose a set nor create a session twice
// (ADR-0002). Pure: the reads and writes come through `SyncPort`. Unit-tested with `npm test`.
import {
	hasWork,
	markSent,
	nextPayload,
	type ExercisePayload,
	type SessionDraft,
} from "./draft.ts";

/** The session was deleted on the server: its draft can never be sent */
export class SessionGoneError extends Error {
	constructor() {
		super("Cette séance a été supprimée.");
	}
}

export type SyncPort = {
	read(): SessionDraft | null;
	update(change: (draft: SessionDraft) => SessionDraft): void;
	drop(): void;
	/** Writes the session with the draft's id; does nothing when it is already there */
	createSession(draft: SessionDraft): Promise<void>;
	/** Rewrites the exercise of this id */
	sendExercise(payload: ExercisePayload): Promise<void>;
	/** Marks the session done at the draft's end */
	closeSession(draft: SessionDraft): Promise<void>;
	deleteSession(): Promise<void>;
};

/** Sends all there is to send; rejects at the first failure, what was confirmed stays confirmed */
export async function syncDraft(port: SyncPort): Promise<void> {
	for (;;) {
		// Read again at each step: the lifter goes on while it is sent
		const draft = port.read();
		if (!draft) return;
		if (draft.discarded) {
			await port.deleteSession();
			port.drop();
			return;
		}
		if (!hasWork(draft)) return;
		if (draft.pending) {
			await port.createSession(draft);
			port.update((current) => ({
				...current,
				pending: false,
				// « Fait comme prévu » is written finished
				closed: current.asPlanned || current.closed,
			}));
			continue;
		}
		const payload = nextPayload(draft);
		if (payload) {
			await port.sendExercise(payload);
			port.update((current) =>
				markSent(current, payload.slotId, payload.revision),
			);
			continue;
		}
		if (draft.finishedAt && !draft.closed) {
			await port.closeSession(draft);
			port.update((current) => ({ ...current, closed: true }));
			continue;
		}
		return;
	}
}

/**
 * One run at a time: a call while one runs makes it run once more after, so a change made as it was
 * ending is never left behind.
 */
export function createRunner(run: () => Promise<void>) {
	let running: Promise<void> | null = null;
	let again = false;
	const start = async () => {
		do {
			again = false;
			await run();
		} while (again);
	};
	return (): Promise<void> => {
		if (running) {
			again = true;
			return running;
		}
		running = start().finally(() => {
			running = null;
		});
		return running;
	};
}
