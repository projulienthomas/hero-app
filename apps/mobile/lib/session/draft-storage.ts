// The guided session drafts of this phone (ADR-0002): one copy in memory, that the screen and the
// sending (session-sync.ts) both read and change, written to the device after each change. A draft where
// nothing was done yet stays in memory only: looking at a session leaves no trace.
import AsyncStorage from "@react-native-async-storage/async-storage";

import {
	hasUnsent,
	isInProgress,
	isKept,
	parseDraft,
	type SessionDraft,
} from "./draft";

const PREFIX = "guided-session:";
/** Older builds pointed to the session in progress here; it is now read from the drafts */
const OLD_ACTIVE_KEY = "guided-session:active";
const draftKey = (sessionId: string) => `${PREFIX}${sessionId}`;

const drafts = new Map<string, SessionDraft>();
const listeners = new Set<() => void>();

// The writes run one after the other: an older draft never lands over a newer one
let writes: Promise<unknown> = Promise.resolve();
function write(task: () => Promise<unknown>) {
	writes = writes
		.then(task)
		.catch((error) => console.warn("Guided session draft:", error));
	return writes;
}

function changed() {
	for (const listener of [...listeners]) listener();
}

export function subscribeDrafts(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The draft in memory; the same object until it changes */
export function getDraft(sessionId: string): SessionDraft | null {
	return drafts.get(sessionId) ?? null;
}

export function allDrafts(): SessionDraft[] {
	return [...drafts.values()];
}

export function putDraft(draft: SessionDraft) {
	const wasKept = drafts.has(draft.sessionId);
	drafts.set(draft.sessionId, draft);
	if (isKept(draft))
		write(() =>
			AsyncStorage.setItem(draftKey(draft.sessionId), JSON.stringify(draft)),
		);
	else if (wasKept)
		write(() => AsyncStorage.removeItem(draftKey(draft.sessionId)));
	changed();
}

/** Changes a draft from its latest version; nothing happens once it was dropped */
export function updateDraft(
	sessionId: string,
	change: (current: SessionDraft) => SessionDraft,
) {
	const current = drafts.get(sessionId);
	if (!current) return;
	const next = change(current);
	if (next !== current) putDraft(next);
}

/** Reads the drafts of the device into memory, once per launch */
let restored: Promise<void> | null = null;
export function restoreDrafts(): Promise<void> {
	restored ??= (async () => {
		try {
			const keys = (await AsyncStorage.getAllKeys()).filter(
				(key) => key.startsWith(PREFIX) && key !== OLD_ACTIVE_KEY,
			);
			const useless: string[] = [];
			for (const [key, raw] of await AsyncStorage.multiGet(keys)) {
				const draft = raw ? parseDraft(JSON.parse(raw)) : null;
				// Opened by an older build and left without a set: nothing to resume nor to send
				if (!draft || !isKept(draft)) useless.push(key);
				else if (!drafts.has(draft.sessionId))
					drafts.set(draft.sessionId, draft);
			}
			if (useless.length > 0) await AsyncStorage.multiRemove(useless);
			changed();
		} catch (error) {
			console.warn("Guided session draft:", error);
		}
	})();
	return restored;
}

export async function loadDraft(
	sessionId: string,
): Promise<SessionDraft | null> {
	if (!drafts.has(sessionId)) await restoreDrafts();
	return getDraft(sessionId);
}

export async function clearDraft(sessionId: string) {
	drafts.delete(sessionId);
	changed();
	await write(() => AsyncStorage.removeItem(draftKey(sessionId)));
}

/**
 * The draft that matters most: one with sets the server does not have, else the session in progress.
 * Signing out drops them all, and warns about it.
 */
export async function loadActiveDraft(): Promise<SessionDraft | null> {
	await restoreDrafts();
	const recent = allDrafts().sort((a, b) =>
		b.updatedAt.localeCompare(a.updatedAt),
	);
	return (
		recent.find((draft) => !draft.discarded && hasUnsent(draft)) ??
		recent.find(isInProgress) ??
		null
	);
}

/** Drops every draft: they are the signed-out user's data */
export async function clearAllDrafts() {
	drafts.clear();
	changed();
	await write(async () => {
		const keys = await AsyncStorage.getAllKeys();
		await AsyncStorage.multiRemove(
			keys.filter((key) => key.startsWith(PREFIX)),
		);
	});
}
