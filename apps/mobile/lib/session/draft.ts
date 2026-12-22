// Draft of a guided session: everything the server does not have yet, saved on the device after each
// change so the session survives the app being killed (ADR-0002). Each slot becomes one logged
// exercise, written once its sets are done; its id is chosen here so a retry never logs it twice.
// Pure functions, unit-tested with `npm test`; storage lives in draft-storage.ts.

import {
	storedReason,
	type StoredTargetReason,
	type TargetReason,
} from "../progression/engine.ts";
import type { Feel } from "./feel.ts";
import type { QuickEntry } from "./quick-routine.ts";
import type { RestTimer } from "./rest.ts";
import type { FinisherKind, QueueStep, StepKind } from "./set-queue.ts";

export const DRAFT_VERSION = 1;
/** A draft untouched for this long is offered to be finished or discarded rather than resumed */
export const STALE_AFTER_MS = 4 * 60 * 60 * 1000;

/** What the app proposed for a set when it was done (progression engine), kept with the set */
export type DraftTarget = {
	weight: number | null;
	repMin: number | null;
	repMax: number | null;
	/** The engine's reason; sent as one of the reasons the database stores (`storedReason`) */
	reason: TargetReason;
};

export type DraftSet = {
	weight: number;
	reps: number;
	completedAt: string;
	target?: DraftTarget | null;
	/** The hold of each rep the set prescribed, recorded with it (absent in older drafts) */
	holdSeconds?: number | null;
};

export type DraftExercise = {
	/** Logged exercise id, chosen by the app */
	id: string;
	/** Bumped on every change to the slot's sets */
	revision: number;
	/** Revision the server confirmed, null before the first write */
	sentRevision: number | null;
	/** Effort noted at the end of the exercise, 0-10 (absent in older drafts) */
	effort?: number | null;
	/** Ressenti noted at the end of the exercise (lib/session/feel.ts; absent in older drafts) */
	feel?: Feel | null;
};

/**
 * What the app knows of a session it opened itself. The row is only written at the first set done, with
 * the id chosen here: looking at a session creates nothing, and a retry never creates it twice.
 */
export type LocalSession = {
	ownerId: string;
	dayId: string;
	programId: string | null;
	label: string;
	/** When it starts, moved to the tap on « Commencer » */
	dateSession: string;
	placeId: string | null;
	/** The day is a « Routine express »: an exercise is one step */
	isQuick: boolean;
};

export type SessionDraft = {
	version: typeof DRAFT_VERSION;
	sessionId: string;
	startedAt: string;
	updatedAt: string;
	/** Current step in the queue; equals the queue length once every step is done or skipped */
	stepIndex: number;
	/**
	 * Key of the current step, null once every step is handled (absent in older drafts). The queue can
	 * change during a session (history loading, a swap), so the step is found again by its key.
	 */
	stepKey?: string | null;
	/** Done sets, by step key */
	sets: Record<string, DraftSet>;
	/** Skipped step keys */
	skipped: string[];
	/** One logged exercise per slot that has a done set, by slot id */
	exercises: Record<string, DraftExercise>;
	rest: RestTimer | null;
	/** Alternative done instead of a slot's movement this session, by slot id (absent in older drafts) */
	swaps?: Record<string, string>;
	/** The variants of the session's place were put in swaps once (ADR-0013); absent in older drafts */
	placeApplied?: boolean;
	/** Set when the app opened the session itself; absent for a session read from the server */
	session?: LocalSession;
	/** The session is not on the server yet */
	pending?: boolean;
	/**
	 * Noted by « Fait comme prévu » (routine-done.ts): written finished, in one go, without a set. A
	 * correction made on this phone adds the sets really done.
	 */
	asPlanned?: boolean;
	/** « Commencer » was tapped: the exercises follow, one at a time */
	begun?: boolean;
	/** The place was picked by hand: the last one used no longer replaces it */
	placePicked?: boolean;
	/** « Routine express »: what was done when it is not the prescription, by slot id */
	entries?: Record<string, QuickEntry>;
	/**
	 * What to send of each exercise changed since the server last confirmed it, by slot id: enough to
	 * send it with the screen closed or the app relaunched, without the program. `isReady`: its sets are
	 * all done or skipped.
	 */
	payloads?: Record<string, StoredPayload>;
	/** The session is over; the server may not know it yet */
	finishedAt?: string | null;
	/** The server confirmed the end */
	closed?: boolean;
	/** Abandoned: the session is to be deleted from the server, then the draft dropped */
	discarded?: boolean;
};

export type StoredPayload = ExercisePayload & { isReady: boolean };

export type ExercisePayload = {
	slotId: string;
	movementId: string;
	id: string;
	revision: number;
	effort: number | null;
	feel: Feel | null;
	sets: {
		weight: number;
		reps: number;
		kind: StepKind;
		side: "left" | "right" | null;
		/** Timed set: the seconds, with reps 0 */
		duration_seconds: number | null;
		hold_seconds: number | null;
		distance_m?: number | null;
		completed_at: string;
		target_weight: number | null;
		target_rep_min: number | null;
		target_rep_max: number | null;
		target_reason: StoredTargetReason | null;
	}[];
};

/** Index of the current step in this queue, found by key so a queue change cannot shift it */
export function currentIndex(draft: SessionDraft, queue: QueueStep[]): number {
	if (draft.stepKey === undefined)
		return Math.min(draft.stepIndex, queue.length);
	if (draft.stepKey !== null) {
		const found = queue.findIndex((step) => step.key === draft.stepKey);
		if (found !== -1) return found;
	}
	return nextOpenStep(draft, queue, -1);
}

function at(draft: SessionDraft, queue: QueueStep[], index: number) {
	return {
		...draft,
		stepIndex: index,
		stepKey: queue[index]?.key ?? null,
	};
}

export function createDraft(sessionId: string, now: Date): SessionDraft {
	const at = now.toISOString();
	return {
		version: DRAFT_VERSION,
		sessionId,
		startedAt: at,
		updatedAt: at,
		stepIndex: 0,
		sets: {},
		skipped: [],
		exercises: {},
		rest: null,
	};
}

/** The draft of a session the app opens itself: nothing is written until a set is done */
export function createLocalDraft(
	sessionId: string,
	session: Omit<LocalSession, "dateSession">,
	now: Date,
): SessionDraft {
	return {
		...createDraft(sessionId, now),
		session: { ...session, dateSession: now.toISOString() },
		pending: true,
	};
}

/** « Commencer »: the session starts now, not when it was opened to look at */
export function beginDraft(draft: SessionDraft, now: Date): SessionDraft {
	const at = now.toISOString();
	return {
		...draft,
		begun: true,
		startedAt: at,
		updatedAt: at,
		...(draft.session && draft.pending
			? { session: { ...draft.session, dateSession: at } }
			: {}),
	};
}

/** Another place before the first set: its variants replace those of the place before */
export function pickPlace(
	draft: SessionDraft,
	placeId: string | null,
	byHand: boolean,
): SessionDraft {
	if (!draft.session || hasWork(draft)) return draft;
	return {
		...draft,
		session: { ...draft.session, placeId },
		placePicked: byHand || draft.placePicked,
		swaps: {},
		placeApplied: false,
	};
}

/**
 * Something was really done: a set, or the end of a session the server already has. Without it, the draft
 * stays in memory only, and leaving the screen leaves no trace.
 */
export function hasWork(draft: SessionDraft): boolean {
	return (
		Boolean(draft.asPlanned) ||
		Object.keys(draft.exercises).length > 0 ||
		(Boolean(draft.finishedAt) && !draft.pending)
	);
}

/** Started and neither finished nor abandoned: what « Reprendre » offers */
export function isInProgress(draft: SessionDraft): boolean {
	return hasWork(draft) && !draft.finishedAt && !draft.discarded;
}

/** Whether the device must remember the draft: until the server has everything */
export function isKept(draft: SessionDraft): boolean {
	if (draft.discarded) return true;
	return hasWork(draft) && !(draft.closed && !hasUnsent(draft));
}

/** Ends the session: the sets left are skipped, the rest stops. The first end time is kept. */
export function finishDraft(
	draft: SessionDraft,
	queue: QueueStep[],
	now: Date,
): SessionDraft {
	const at = now.toISOString();
	return {
		...draft,
		skipped: [
			...draft.skipped,
			...queue.filter((step) => !isHandled(draft, step)).map((s) => s.key),
		],
		stepIndex: queue.length,
		stepKey: null,
		rest: null,
		finishedAt: draft.finishedAt ?? at,
		updatedAt: at,
	};
}

/** « Routine express »: takes an exercise back, while the server does not have it */
export function undoStep(
	draft: SessionDraft,
	queue: QueueStep[],
	index: number,
	now: Date,
): SessionDraft {
	const step = queue[index];
	const exercise = step ? draft.exercises[step.slotId] : undefined;
	if (!step || !draft.sets[step.key] || !exercise) return draft;
	if (exercise.sentRevision !== null) return draft;
	const { [step.key]: _set, ...sets } = draft.sets;
	const { [step.slotId]: _exercise, ...exercises } = draft.exercises;
	const { [step.slotId]: _payload, ...payloads } = draft.payloads ?? {};
	return {
		...draft,
		sets,
		exercises,
		payloads,
		updatedAt: now.toISOString(),
	};
}

/**
 * Keeps what is to send of each exercise changed (`payloads`, from the sets as they are now) beside the
 * sets, so that sending needs nothing but the draft.
 */
export function storePayloads(
	draft: SessionDraft,
	payloads: ExercisePayload[],
	isReady: (slotId: string) => boolean,
): SessionDraft {
	return {
		...draft,
		payloads: {
			...draft.payloads,
			...Object.fromEntries(
				payloads.map((payload) => [
					payload.slotId,
					{ ...payload, isReady: isReady(payload.slotId) },
				]),
			),
		},
	};
}

/** The next exercise to send: its sets are done, or the session is over; null when none is left */
export function nextPayload(draft: SessionDraft): StoredPayload | null {
	return (
		Object.values(draft.payloads ?? {}).find((payload) => {
			const exercise = draft.exercises[payload.slotId];
			return (
				exercise !== undefined &&
				exercise.revision === payload.revision &&
				exercise.sentRevision !== exercise.revision &&
				(payload.isReady || Boolean(draft.finishedAt))
			);
		}) ?? null
	);
}

/** An exercise changed whose content to send is not in the draft (one of an older build) */
export function lacksPayload(draft: SessionDraft): boolean {
	return Object.entries(draft.exercises).some(
		([slotId, exercise]) =>
			exercise.sentRevision !== exercise.revision &&
			draft.payloads?.[slotId]?.revision !== exercise.revision,
	);
}

function isHandled(draft: SessionDraft, step: QueueStep): boolean {
	return Boolean(draft.sets[step.key]) || draft.skipped.includes(step.key);
}

/** First step after `from` that is neither done nor skipped; the queue length when none is left */
export function nextOpenStep(
	draft: SessionDraft,
	queue: QueueStep[],
	from: number,
): number {
	for (let i = from + 1; i < queue.length; i++) {
		if (!isHandled(draft, queue[i])) return i;
	}
	for (let i = 0; i <= Math.min(from, queue.length - 1); i++) {
		if (!isHandled(draft, queue[i])) return i;
	}
	return queue.length;
}

/** Logs a set: the slot's exercise must be (re)written and the rest after the step starts */
export function completeStep(
	draft: SessionDraft,
	queue: QueueStep[],
	index: number,
	values: {
		weight: number;
		reps: number;
		target?: DraftTarget | null;
		holdSeconds?: number | null;
	},
	now: Date,
	newId: () => string,
): SessionDraft {
	const step = queue[index];
	if (!step) return draft;
	const exercise = draft.exercises[step.slotId];
	const updated: SessionDraft = {
		...draft,
		updatedAt: now.toISOString(),
		sets: {
			...draft.sets,
			[step.key]: { ...values, completedAt: now.toISOString() },
		},
		skipped: draft.skipped.filter((key) => key !== step.key),
		exercises: {
			...draft.exercises,
			[step.slotId]: exercise
				? { ...exercise, revision: exercise.revision + 1 }
				: { id: newId(), revision: 1, sentRevision: null },
		},
	};
	const next = nextOpenStep(updated, queue, index);
	return {
		...at(updated, queue, next),
		rest:
			next < queue.length && step.restAfterSeconds > 0
				? { startedAt: now.getTime(), durationSeconds: step.restAfterSeconds }
				: null,
	};
}

/** Skips a set without logging it; no rest starts */
export function skipStep(
	draft: SessionDraft,
	queue: QueueStep[],
	index: number,
	now: Date,
): SessionDraft {
	const step = queue[index];
	if (!step || isHandled(draft, step)) return draft;
	const updated = {
		...draft,
		updatedAt: now.toISOString(),
		skipped: [...draft.skipped, step.key],
	};
	return at(updated, queue, nextOpenStep(updated, queue, index));
}

export function goToStep(
	draft: SessionDraft,
	queue: QueueStep[],
	index: number,
	now: Date,
): SessionDraft {
	if (index < 0 || index > queue.length) return draft;
	return { ...at(draft, queue, index), updatedAt: now.toISOString() };
}

export function setRest(
	draft: SessionDraft,
	rest: RestTimer | null,
	now: Date,
): SessionDraft {
	return { ...draft, rest, updatedAt: now.toISOString() };
}

/**
 * Does an alternative instead of the slot's movement for this session (null goes back to it). Only
 * before the slot's first set: its logged exercise is about one movement.
 */
export function swapMovement(
	draft: SessionDraft,
	queue: QueueStep[],
	slotId: string,
	movementId: string | null,
	now: Date,
): SessionDraft {
	if (queue.some((step) => step.slotId === slotId && draft.sets[step.key]))
		return draft;
	const swaps = { ...(draft.swaps ?? {}) };
	if (movementId) swaps[slotId] = movementId;
	else delete swaps[slotId];
	return { ...draft, swaps, updatedAt: now.toISOString() };
}

/**
 * The variants the session's place calls for (lib/equipment/resolve.ts, swapsOf), put in once: a slot
 * already started or already swapped by hand keeps what it has. Later changes are the user's swaps.
 */
export function applyPlaceSwaps(
	draft: SessionDraft,
	queue: QueueStep[],
	placeSwaps: Record<string, string>,
	now: Date,
): SessionDraft {
	if (draft.placeApplied) return draft;
	const swaps = { ...(draft.swaps ?? {}) };
	for (const [slotId, movementId] of Object.entries(placeSwaps)) {
		const started = queue.some(
			(step) => step.slotId === slotId && draft.sets[step.key],
		);
		if (!started && !swaps[slotId]) swaps[slotId] = movementId;
	}
	return { ...draft, swaps, placeApplied: true, updatedAt: now.toISOString() };
}

/**
 * Slots already logged in this session outside the guided session (the classic exercise screen): their
 * open steps are skipped so the guided session does not log them a second time.
 */
export function skipLoggedElsewhere(
	draft: SessionDraft,
	queue: QueueStep[],
	slotIds: string[],
	now: Date,
): SessionDraft {
	const keys = queue
		.filter(
			(step) =>
				slotIds.includes(step.slotId) &&
				!draft.exercises[step.slotId] &&
				!isHandled(draft, step),
		)
		.map((step) => step.key);
	if (keys.length === 0) return draft;
	const updated = {
		...draft,
		updatedAt: now.toISOString(),
		skipped: [...draft.skipped, ...keys],
	};
	const index = currentIndex(draft, queue);
	return queue[index] && keys.includes(queue[index].key)
		? at(updated, queue, nextOpenStep(updated, queue, index))
		: updated;
}

export function isSlotComplete(
	draft: SessionDraft,
	queue: QueueStep[],
	slotId: string,
): boolean {
	return queue
		.filter((step) => step.slotId === slotId)
		.every((step) => isHandled(draft, step));
}

export function isFinished(draft: SessionDraft, queue: QueueStep[]): boolean {
	return queue.every((step) => isHandled(draft, step));
}

/**
 * Exercises the server does not have in their latest version. By default only slots whose every set
 * is done or skipped; `includeIncomplete` when the session is finished early.
 */
export function exercisesToSend(
	draft: SessionDraft,
	queue: QueueStep[],
	options: { includeIncomplete?: boolean } = {},
): ExercisePayload[] {
	const result: ExercisePayload[] = [];
	for (const [slotId, exercise] of Object.entries(draft.exercises)) {
		if (exercise.sentRevision === exercise.revision) continue;
		if (!options.includeIncomplete && !isSlotComplete(draft, queue, slotId))
			continue;
		const steps = queue.filter(
			(step) => step.slotId === slotId && draft.sets[step.key],
		);
		if (steps.length === 0) continue;
		result.push({
			slotId,
			movementId: steps[0].movementId,
			id: exercise.id,
			revision: exercise.revision,
			effort: exercise.effort ?? null,
			feel: exercise.feel ?? null,
			sets: steps.map((step) => {
				const set = draft.sets[step.key];
				return {
					weight: set.weight,
					// A timed set keeps its seconds in the draft's reps field
					reps: step.measure === "duration" ? 0 : set.reps,
					duration_seconds: step.measure === "duration" ? set.reps : null,
					hold_seconds: set.holdSeconds ?? null,
					kind: step.kind,
					side: step.side,
					completed_at: set.completedAt,
					target_weight: set.target?.weight ?? null,
					target_rep_min: set.target?.repMin ?? null,
					target_rep_max: set.target?.repMax ?? null,
					target_reason: set.target ? storedReason(set.target.reason) : null,
				};
			}),
		});
	}
	return result;
}

/** What finishing a session needs of a slot to send its sets without the set queue */
export type DraftSlot = {
	id: string;
	/** The movement done in the slot this session: its own, or the alternative swapped in the draft */
	movementId: string;
	measure: "reps" | "duration";
	/** A switch's sets are logged with the slot's movement, as the guided session sends them */
	finisherKind: FinisherKind | null;
};

/** The slots of a session's day as the draft needs them, with the alternatives swapped in the draft */
export function draftSlots(
	slots: {
		id: string;
		movement: { id: string; measure: "reps" | "duration" };
		alternatives: { movement: { id: string; measure: "reps" | "duration" } }[];
		finisher_kind: FinisherKind | null;
	}[],
	draft: SessionDraft,
): DraftSlot[] {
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

const FINISHER_KIND: Record<FinisherKind, StepKind> = {
	drop_sets: "drop",
	cheat_reps: "cheat",
	switch: "switch",
	mini_sets: "mini",
};

/** A step key read back: `${slotId}:${part}:${side}`, part a round, `w<n>` or `f<n>` (set-queue.ts) */
function readKey(key: string) {
	const [slotId, part, side] = key.split(":");
	const match = /^(w|f)?(\d+)$/.exec(part ?? "");
	if (!slotId || !match) return null;
	return {
		slotId,
		group: match[1] === "w" ? 0 : match[1] === "f" ? 2 : 1,
		index: Number(match[2]),
		side: side === "left" || side === "right" ? side : null,
	} as const;
}

/**
 * Every exercise of the draft the server does not have in its latest version, done or not, built from
 * the draft alone: what finishing a session from the session screen sends, where the set queue (which
 * depends on the targets for its warm-ups) is not built. The sets keep the queue's order: warm-ups,
 * rounds with the left side first, finisher parts. `missing`: slots the program no longer has, which
 * cannot be sent.
 */
export function unsentExercises(
	draft: SessionDraft,
	slots: DraftSlot[],
): { payloads: ExercisePayload[]; missing: string[] } {
	const payloads: ExercisePayload[] = [];
	const missing: string[] = [];
	const sideOrder = { left: 0, right: 1 } as const;
	for (const [slotId, exercise] of Object.entries(draft.exercises)) {
		if (exercise.sentRevision === exercise.revision) continue;
		const keys = Object.keys(draft.sets)
			.map((key) => ({ key, read: readKey(key) }))
			.filter((entry) => entry.read?.slotId === slotId)
			.sort(
				(a, b) =>
					a.read!.group - b.read!.group ||
					a.read!.index - b.read!.index ||
					(a.read!.side ? sideOrder[a.read!.side] : 0) -
						(b.read!.side ? sideOrder[b.read!.side] : 0),
			);
		if (keys.length === 0) continue;
		const slot = slots.find((s) => s.id === slotId);
		if (!slot) {
			missing.push(slotId);
			continue;
		}
		payloads.push({
			slotId,
			movementId: slot.movementId,
			id: exercise.id,
			revision: exercise.revision,
			effort: exercise.effort ?? null,
			feel: exercise.feel ?? null,
			sets: keys.map(({ key, read }) => {
				const set = draft.sets[key];
				const kind: StepKind =
					read!.group === 0
						? "warmup"
						: read!.group === 1
							? "working"
							: FINISHER_KIND[slot.finisherKind ?? "drop_sets"];
				return {
					weight: set.weight,
					// A timed set keeps its seconds in the draft's reps field
					reps: slot.measure === "duration" ? 0 : set.reps,
					duration_seconds: slot.measure === "duration" ? set.reps : null,
					hold_seconds: set.holdSeconds ?? null,
					kind,
					side: read!.side,
					completed_at: set.completedAt,
					target_weight: set.target?.weight ?? null,
					target_rep_min: set.target?.repMin ?? null,
					target_rep_max: set.target?.repMax ?? null,
					target_reason: set.target ? storedReason(set.target.reason) : null,
				};
			}),
		});
	}
	return { payloads, missing };
}

/**
 * The effort and the ressenti noted at the end of a slot's exercise: the exercise is sent again with them.
 * Nothing changes for a slot without a done set.
 */
export function setExerciseFeel(
	draft: SessionDraft,
	slotId: string,
	values: { effort: number | null; feel: Feel | null },
	now: Date,
): SessionDraft {
	const exercise = draft.exercises[slotId];
	if (!exercise) return draft;
	return {
		...draft,
		updatedAt: now.toISOString(),
		exercises: {
			...draft.exercises,
			[slotId]: {
				...exercise,
				effort: values.effort,
				feel: values.feel,
				revision: exercise.revision + 1,
			},
		},
	};
}

/** The server confirmed a revision; a later edit keeps the exercise to send */
export function markSent(
	draft: SessionDraft,
	slotId: string,
	revision: number,
): SessionDraft {
	const exercise = draft.exercises[slotId];
	if (!exercise) return draft;
	const { [slotId]: payload, ...payloads } = draft.payloads ?? {};
	return {
		...draft,
		// Confirmed: nothing left to send, unless it changed meanwhile
		...(payload && payload.revision <= revision ? { payloads } : {}),
		exercises: {
			...draft.exercises,
			[slotId]: {
				...exercise,
				sentRevision: Math.max(exercise.sentRevision ?? 0, revision),
			},
		},
	};
}

/** How many exercises the server does not have in their latest version */
export function unsentCount(draft: SessionDraft): number {
	return Object.values(draft.exercises).filter(
		(exercise) => exercise.sentRevision !== exercise.revision,
	).length;
}

/** Something the server does not have: a set, or the end of the session */
export function hasUnsent(draft: SessionDraft): boolean {
	return hasUnsentSets(draft) || (Boolean(draft.finishedAt) && !draft.closed);
}

export function hasUnsentSets(draft: SessionDraft): boolean {
	return Object.values(draft.exercises).some(
		(exercise) => exercise.sentRevision !== exercise.revision,
	);
}

export function isStale(draft: SessionDraft, now: Date): boolean {
	return now.getTime() - new Date(draft.updatedAt).getTime() > STALE_AFTER_MS;
}

/** Reads a stored draft; anything unknown or from an unsupported version is dropped */
export function parseDraft(raw: unknown): SessionDraft | null {
	if (typeof raw !== "object" || raw === null) return null;
	const draft = raw as Partial<SessionDraft>;
	if (draft.version !== DRAFT_VERSION) return null;
	if (
		typeof draft.sessionId !== "string" ||
		typeof draft.stepIndex !== "number" ||
		typeof draft.sets !== "object" ||
		typeof draft.exercises !== "object" ||
		!Array.isArray(draft.skipped)
	)
		return null;
	return draft as SessionDraft;
}

/**
 * Whether a slot's working sets were done one side at a time in this draft (true), both sides at once
 * (false), or not yet started (null). Once a set is done or skipped the queue keeps that shape, so a
 * change to the movement's setting during the session cannot drop the sets already recorded.
 */
export function sidesInDraft(
	draft: SessionDraft,
	slotId: string,
): boolean | null {
	const keys = [...Object.keys(draft.sets), ...draft.skipped];
	let sides: boolean | null = null;
	for (const key of keys) {
		const [id, round, side] = key.split(":");
		if (id !== slotId || !/^\d+$/.test(round ?? "")) continue;
		if (side === "left" || side === "right") return true;
		if (side === "-") sides = false;
	}
	return sides;
}
