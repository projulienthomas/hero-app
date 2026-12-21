import { useIsRestoring } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import {
	DEFAULT_INCREMENT,
	roundToIncrement,
	warmupRamp,
	type SetTarget,
} from "@/lib/progression/engine";
import { fitTargets, isBandLevel } from "@/lib/equipment/loads";
import {
	presetPlace,
	resolveDay,
	resolveSlot,
	swapsOf,
	variantBadge,
} from "@/lib/equipment/resolve";
import { prescriptionTemplate } from "@/lib/equipment/template";
import {
	alternativeDone,
	slotAsVariant,
	slotWithVariantDose,
} from "@/lib/equipment/variant";
import { performanceHistory } from "@/lib/progression/history";
import { DEFAULT_SET_COUNT, targetsFor } from "@/lib/progression/slot-targets";
import { queryClient } from "@/lib/queries/client";
import { useLastPerformances } from "@/lib/queries/exercises";
import { lastPerformedSets } from "@/lib/logged-sets";
import { slotWithMovementSettings } from "@/lib/movement-settings";
import { useMovementSettings } from "@/lib/queries/movements";
import { useLastPlaceId, usePlaces } from "@/lib/queries/places";
import { useProgram, usePrograms } from "@/lib/queries/programs";
import { useSession } from "@/lib/queries/sessions";
import { hasNoLoad, type Movement, type Slot } from "@/lib/queries/types";

import {
	applyPlaceSwaps,
	beginDraft,
	completeStep,
	createDraft,
	currentIndex,
	draftSlots,
	finishDraft,
	goToStep,
	hasWork,
	isFinished,
	isKept,
	isSlotComplete,
	pickPlace,
	setExerciseFeel,
	setRest,
	sidesInDraft,
	skipLoggedElsewhere,
	skipStep,
	storePayloads,
	swapMovement,
	undoStep,
	unsentExercises,
	type ExercisePayload,
	type SessionDraft,
} from "./draft";
import {
	clearDraft,
	getDraft,
	loadDraft,
	putDraft,
	subscribeDrafts,
	updateDraft,
} from "./draft-storage";
import type { Feel } from "./feel";
import {
	entrySets,
	prefilledEntry,
	quickQueue,
	type QuickEntry,
} from "./quick-routine";
import { adjustRest, type RestTimer } from "./rest";
import { scheduleRestNotification } from "./rest-notification";
import { abandonSession, syncSession, useSyncStatus } from "./session-sync";
import {
	buildSetQueue,
	partLabel,
	type QueueSlot,
	type QueueStep,
} from "./set-queue";

// Offline, a request can hang instead of failing: past this delay, render from what the device has
const LOAD_TIMEOUT_MS = 10_000;

// Movement done for a slot this session: its own, or the alternative picked in the draft
function movementFor(slot: Slot, swaps: Record<string, string>): Movement {
	const swapped = swaps[slot.id];
	return (
		slot.alternatives.find((a) => a.movement.id === swapped)?.movement ??
		slot.movement
	);
}

function queueSlots(
	slots: Slot[],
	swaps: Record<string, string>,
	firstTargets: Map<string, number | null>,
	draft: SessionDraft | null,
): QueueSlot[] {
	return slots.map((slot) => {
		const movement = movementFor(slot, swaps);
		// A slot already started keeps its sides, whatever the setting says now
		const started = draft ? sidesInDraft(draft, slot.id) : null;
		const working = firstTargets.get(slot.id) ?? null;
		return {
			id: slot.id,
			movementId: movement.id,
			position: slot.position,
			supersetGroup: slot.superset_group,
			restSeconds: slot.rest_seconds,
			unilateral: started ?? movement.unilateral,
			measure: movement.measure,
			restPerSide: slot.rest_per_side,
			sets:
				slot.set_prescriptions.length > 0
					? slot.set_prescriptions.map((p) => ({
							position: p.position,
							restSeconds: p.rest_seconds,
						}))
					: Array.from({ length: DEFAULT_SET_COUNT }, (_, i) => ({
							position: i + 1,
							restSeconds: null,
						})),
			// Key lifts with an external load warm up from the empty bar to the first target
			warmup:
				slot.is_key_lift &&
				movement.load_type === "external" &&
				movement.measure !== "duration" &&
				working
					? warmupRamp({ workingWeight: working })
					: [],
			finisher: slot.finisher_kind
				? {
						kind: slot.finisher_kind,
						count: slot.finisher_count ?? 1,
						restSeconds: slot.finisher_rest_seconds,
						movementId: slot.finisher_movement_id,
					}
				: null,
		};
	});
}

const quickSlot = (slot: Slot) => ({
	id: slot.id,
	movementId: slot.movement_id,
	measure: slot.movement.measure,
	unilateral: slot.movement.unilateral,
	set_prescriptions: slot.set_prescriptions,
});

/**
 * State of a session being done, from the look at it to its end: the day's steps (the sets of a guided
 * session, the exercises of a « Routine express »), the draft kept on the device and the rest timer.
 * Every change goes to the draft; session-sync.ts sends it, whatever this screen becomes. ADR-0002.
 */
export function useGuidedSession(sessionId: string) {
	const draft = useSyncExternalStore(subscribeDrafts, () =>
		getDraft(sessionId),
	);
	const sync = useSyncStatus(sessionId);
	// Opened by the app: all it needs is in the draft, the server is not waited for
	const local = draft?.session ?? null;
	const sessionQuery = useSession(sessionId, {
		isLocal: !draft || Boolean(draft.pending),
	});
	// The program of the session's day, whichever program is active: a session of another program runs
	// the same way, and resuming a draft does not depend on the profile
	const programsQuery = usePrograms();
	const programQuery = useProgram(
		local?.programId ??
			(local &&
				programsQuery.data?.find((program) =>
					program.program_days.some((d) => d.id === local.dayId),
				)?.id) ??
			sessionQuery.data?.program_day?.program_id ??
			null,
	);
	const settingsQuery = useMovementSettings();
	const placesQuery = usePlaces();
	const lastPlaceId = useLastPlaceId();
	// The device copy of the queries is being read back (lib/queries/persist.ts)
	const isRestoring = useIsRestoring();

	const dayId = local?.dayId ?? sessionQuery.data?.program_day_id ?? null;
	const isQuick =
		local?.isQuick ??
		sessionQuery.data?.program_day?.execution_mode === "quick";
	const day =
		programQuery.data?.program_days.find((d) => d.id === dayId) ?? null;
	// The user's settings for library movements: sides and load step
	const settings = settingsQuery.data ?? new Map();
	const baseSlots = (day?.slots ?? []).map((slot) =>
		slotWithMovementSettings(slot, settings),
	);
	// Where the session is done (ADR-0013): its equipment picks the variants and rounds the targets
	const placeId = local ? local.placeId : (sessionQuery.data?.place_id ?? null);
	const place =
		(placesQuery.data ?? []).find((item) => item.id === placeId) ?? null;

	const [now, setNow] = useState(() => Date.now());
	const [waitedTooLong, setWaitedTooLong] = useState(false);

	const swaps = draft?.swaps ?? {};
	// Each slot with the dose of the variant done today, when it has its own
	const slots = baseSlots.map((slot) =>
		slotWithVariantDose(
			slot,
			swaps[slot.id],
			prescriptionTemplate(slot, movementFor(slot, swaps)),
		),
	);
	// A « Routine express » reads the slot as the variant makes it, movement included
	const quickSlots = baseSlots.map((slot) =>
		slotAsVariant(
			slot,
			swaps[slot.id],
			prescriptionTemplate(slot, movementFor(slot, swaps)),
		),
	);
	// Every movement the session may do: the slots', their alternatives' (to swap) and switch finishers'
	const lastPerformances = useLastPerformances(
		[
			...new Set(
				slots.flatMap((slot) => [
					slot.movement_id,
					...slot.alternatives.map((a) => a.movement.id),
				]),
			),
		],
		sessionId,
	);

	// Targets of a slot's working sets, from the last performance of the movement done today
	const workingTargets = (slot: Slot): SetTarget[] | null => {
		const movement = movementFor(slot, swaps);
		const performances = lastPerformances.byMovement.get(movement.id);
		// Unknown history (offline, not cached): no target rather than a wrong calibration
		if (performances === undefined) return null;
		const history = performanceHistory(performances);
		// The loads the place's equipment allows; a variant's own load starts a movement never done
		return fitTargets({
			targets: targetsFor(slot, movement, history),
			equipment: movement.equipment,
			place,
			lastWeights: (history[0] ?? []).map((set) => set.weight),
			startLoad: alternativeDone(slot.alternatives, swaps[slot.id])?.load_kg,
		});
	};
	// The badge of a variant the place chose, and the label of the variant done
	const variantOf = (step: QueueStep) => {
		const slot = baseSlots.find((item) => item.id === step.slotId);
		const swapped = slot ? swaps[slot.id] : undefined;
		if (!slot || !swapped || step.kind === "switch") return null;
		return {
			badge:
				place && resolveSlot(slot, place).movementId === swapped
					? variantBadge(place.name)
					: null,
			label: alternativeDone(slot.alternatives, swapped)?.label ?? null,
		};
	};
	// A band's load is a level at this place, not kg
	const isLevel = (step: QueueStep) =>
		isBandLevel(movementOf(step)?.equipment ?? null, place);
	// What was lifted last time on the movement of a working step: the sets to beat, and when
	const lastOf = (step: QueueStep) => {
		if (step.kind !== "working") return null;
		const slot = slots.find((s) => s.id === step.slotId);
		if (!slot) return null;
		const last = lastPerformances.byMovement.get(
			movementFor(slot, swaps).id,
		)?.[0];
		if (!last) return null;
		// Sets saved without reps by an older build are not sets to beat
		const sets = lastPerformedSets(last.logged_sets);
		if (sets.length === 0) return null;
		return {
			date: last.sessions?.date_session ?? last.created_at,
			sets,
			setIndex: step.setIndex,
		};
	};
	const slotQueue = queueSlots(
		slots,
		swaps,
		new Map(
			slots.map((slot) => [slot.id, workingTargets(slot)?.[0]?.weight ?? null]),
		),
		draft,
	);
	const queue = isQuick
		? quickQueue(quickSlots.map(quickSlot))
		: buildSetQueue(slotQueue);

	// What a step of a « Routine express » records: the prescription (with the variant's own load), or
	// what was changed by hand
	const entryOf = (slotId: string): QuickEntry | null => {
		const slot = quickSlots.find((item) => item.id === slotId);
		if (!slot) return null;
		const changed = draft?.entries?.[slotId];
		if (changed) return changed;
		const prefilled = prefilledEntry(quickSlot(slot));
		const load = alternativeDone(slot.alternatives, slot.movement_id)?.load_kg;
		return load != null && !hasNoLoad(slot.movement)
			? { ...prefilled, weight: load }
			: prefilled;
	};

	// What the server is to receive of each exercise changed since it last confirmed it
	const unsentOf = (current: SessionDraft): ExercisePayload[] => {
		if (!isQuick)
			return unsentExercises(current, draftSlots(baseSlots, current)).payloads;
		return quickSlots.flatMap((slot): ExercisePayload[] => {
			const exercise = current.exercises[slot.id];
			const set = current.sets[slot.id];
			const entry = current.entries?.[slot.id] ?? entryOf(slot.id);
			if (!exercise || !set || !entry) return [];
			if (exercise.sentRevision === exercise.revision) return [];
			return [
				{
					slotId: slot.id,
					movementId: slot.movement_id,
					id: exercise.id,
					revision: exercise.revision,
					effort: exercise.effort ?? null,
					feel: exercise.feel ?? null,
					sets: entrySets(quickSlot(slot), entry, set.completedAt),
				},
			];
		});
	};

	// Every change goes through here: the draft, with what is to send of it, then the sending. An
	// exercise of a routine leaves at its end: until then it can be taken back.
	const store = (change: (current: SessionDraft) => SessionDraft) =>
		updateDraft(sessionId, (current) => {
			const next = change(current);
			if (next === current || !day) return next;
			return storePayloads(
				next,
				unsentOf(next),
				(slotId) => !isQuick && isSlotComplete(next, queue, slotId),
			);
		});
	const apply = (change: (current: SessionDraft) => SessionDraft) => {
		store(change);
		// A rest may have just started: render it from the current clock, not the last tick
		setNow(() => Date.now());
	};
	// After a set: the last one ends the session by itself, a set corrected after the end leads back to it
	const settle = (current: SessionDraft) =>
		current.finishedAt || isFinished(current, queue)
			? finishDraft(current, queue, new Date())
			: current;

	const slotOf = (step: QueueStep) =>
		(isQuick ? quickSlots : slots).find((slot) => slot.id === step.slotId) ??
		null;
	const movementOf = (step: QueueStep): Movement | null => {
		const slot = slotOf(step);
		if (!slot) return null;
		if (step.kind === "switch") return slot.finisher_movement ?? slot.movement;
		return movementFor(slot, swaps);
	};

	const targetOf = (step: QueueStep): SetTarget | null => {
		const slot = slotOf(step);
		if (!slot) return null;
		if (step.kind === "warmup") {
			const set = slotQueue.find((s) => s.id === slot.id)?.warmup?.[
				step.setIndex
			];
			return set
				? {
						position: step.setIndex + 1,
						weight: set.weight,
						repMin: set.reps,
						repMax: set.reps,
						reason: "derived",
					}
				: null;
		}
		if (step.kind === "drop") {
			// Nothing to remove from a movement done without a load
			if (hasNoLoad(movementFor(slot, swaps))) return null;
			// Each drop removes the slot's step from the load just lifted (about 20 % without one)
			const previous = [...queue.slice(0, queue.indexOf(step))]
				.reverse()
				.find((s) => s.slotId === slot.id && draft?.sets[s.key]);
			const lifted = previous
				? (draft?.sets[previous.key].weight ?? null)
				: null;
			if (lifted === null) return null;
			const lighter =
				slot.finisher_load_step !== null
					? lifted - slot.finisher_load_step
					: lifted * 0.8;
			return {
				position: step.setIndex + 1,
				weight: roundToIncrement(
					lighter,
					movementFor(slot, swaps).increment_kg ?? DEFAULT_INCREMENT,
				),
				repMin: null,
				repMax: null,
				reason: "derived",
			};
		}
		if (step.kind !== "working" || isQuick) return null;
		return workingTargets(slot)?.[step.setIndex] ?? null;
	};

	const alternativesOf = (step: QueueStep) => {
		const slot = baseSlots.find((item) => item.id === step.slotId);
		return slot
			? [slot.movement, ...slot.alternatives.map((a) => a.movement)]
			: [];
	};

	const nextLabel = (index: number) => {
		const step = queue[index];
		const movement = step ? movementOf(step) : null;
		return movement ? `${movement.name}, ${partLabel(step)}` : null;
	};

	// The target shown is kept with the set: what the app proposed, beside what was lifted
	const complete = (
		index: number,
		values: { weight: number; reps: number; holdSeconds?: number | null },
	) => {
		const step = queue[index];
		const target = step ? targetOf(step) : null;
		apply((current) =>
			settle(
				completeStep(
					current,
					queue,
					index,
					{
						...values,
						target: target
							? {
									weight: target.weight,
									repMin: target.repMin,
									repMax: target.repMax,
									reason: target.reason,
								}
							: null,
					},
					new Date(),
					randomUUID,
				),
			),
		);
	};
	/** « Routine express »: an exercise done, as prescribed or as the entry says */
	const completeQuick = (index: number, entry?: QuickEntry) =>
		apply((current) =>
			settle(
				completeStep(
					entry
						? {
								...current,
								entries: { ...current.entries, [queue[index].slotId]: entry },
							}
						: current,
					queue,
					index,
					{ weight: 0, reps: 0 },
					new Date(),
					randomUUID,
				),
			),
		);
	const undo = (index: number) =>
		apply((current) => undoStep(current, queue, index, new Date()));
	// The effort and the ressenti noted at the end of an exercise: it is sent again with them. Those of a
	// routine are its exercises' all together (slotId null).
	const noteFeel = (
		slotId: string | null,
		values: { effort: number | null; feel: Feel | null },
	) =>
		apply((current) =>
			(slotId ? [slotId] : Object.keys(current.exercises)).reduce(
				(next, id) => setExerciseFeel(next, id, values, new Date()),
				current,
			),
		);
	const skip = (index: number) =>
		apply((current) => settle(skipStep(current, queue, index, new Date())));
	const goTo = (index: number) =>
		apply((current) => goToStep(current, queue, index, new Date()));
	const changeRest = (deltaSeconds: number) =>
		apply((current) =>
			current.rest
				? setRest(
						current,
						adjustRest(current.rest, deltaSeconds, Date.now()),
						new Date(),
					)
				: current,
		);
	const stopRest = () => apply((current) => setRest(current, null, new Date()));
	// Before the slot's first set only; the original movement passed back drops the swap
	const swap = (slotId: string, movementId: string) =>
		apply((current) => {
			const slot = slots.find((s) => s.id === slotId);
			const next = swapMovement(
				current,
				queue,
				slotId,
				slot && movementId !== slot.movement_id ? movementId : null,
				new Date(),
			);
			// What was noted was about the movement before
			const { [slotId]: _, ...entries } = next.entries ?? {};
			return next === current ? next : { ...next, entries };
		});

	const begin = () => apply((current) => beginDraft(current, new Date()));
	const choosePlace = (id: string | null) =>
		apply((current) => pickPlace(current, id, true));
	/** Ends the session here: the sets left are skipped. Also the way back to its end after a correction. */
	const finish = () =>
		apply((current) => finishDraft(current, queue, new Date()));
	const abandon = () => abandonSession(sessionId);

	useEffect(() => {
		const timer = setTimeout(() => setWaitedTooLong(true), LOAD_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [sessionId]);

	// The draft of this session, or a new one for a session of the server. Left without anything done, it
	// is forgotten: looking at a session leaves no trace.
	useEffect(() => {
		let isLeft = false;
		loadDraft(sessionId).then((stored) => {
			if (!stored && !isLeft) putDraft(createDraft(sessionId, new Date()));
		});
		return () => {
			isLeft = true;
			const left = getDraft(sessionId);
			if (left && !isKept(left)) clearDraft(sessionId);
		};
	}, [sessionId]);

	// The place offered first, when it was not known yet as the session opened
	const presetId =
		presetPlace(placesQuery.data ?? [], lastPlaceId.data ?? null)?.id ?? null;
	useEffect(() => {
		if (!local || local.placeId || draft?.placePicked || draft?.begun) return;
		if (presetId) store((current) => pickPlace(current, presetId, false));
	}, [presetId, draft === null]);

	// The variants of the session's place, put in the draft once the day and the place are known
	const placeReady =
		day !== null &&
		(local !== null || sessionQuery.data !== undefined) &&
		(placeId === null || placesQuery.data !== undefined);
	useEffect(() => {
		if (!draft || draft.placeApplied || !placeReady) return;
		const placeSwaps = swapsOf(resolveDay(baseSlots, place));
		store((current) => applyPlaceSwaps(current, queue, placeSwaps, new Date()));
	}, [placeReady, placeId, draft === null]);

	// Exercises of this session logged outside the guided session (classic exercise screen): their
	// slots are skipped here so they are not logged twice
	const ownIds = new Set(
		Object.values(draft?.exercises ?? {}).map((e) => e.id),
	);
	const loggedElsewhere = (sessionQuery.data?.logged_exercises ?? [])
		.filter((e) => e.slot_id && !ownIds.has(e.id))
		.map((e) => e.slot_id as string);
	const loggedElsewhereKey = loggedElsewhere.join();
	useEffect(() => {
		if (loggedElsewhere.length === 0 || queue.length === 0) return;
		store((current) =>
			skipLoggedElsewhere(current, queue, loggedElsewhere, new Date()),
		);
	}, [loggedElsewhereKey, queue.length, draft === null]);

	// Sent after each change; a draft of an older build first learns what it has to send
	useEffect(() => {
		if (!draft || !hasWork(draft)) return;
		const isUnknown = (payload: ExercisePayload) =>
			draft.payloads?.[payload.slotId]?.revision !== payload.revision;
		if (day && unsentOf(draft).some(isUnknown))
			store((current) => ({ ...current }));
		else syncSession(sessionId);
	}, [draft, day === null]);

	// One notification for the end of the rest and its Live Activity, replaced whenever the timer changes
	const rest: RestTimer | null = draft?.rest ?? null;
	const restKey = rest ? `${rest.startedAt}:${rest.durationSeconds}` : null;
	// The label is part of the key: after a relaunch the program loads after the draft
	const restLabel = draft ? nextLabel(currentIndex(draft, queue)) : null;
	// Not before the draft is read: the rest it may hold would be cancelled, then shown again
	useEffect(() => {
		if (!draft) return;
		scheduleRestNotification(rest, restLabel, sessionId);
	}, [restKey, restLabel, draft === null]);

	// Tick only while resting; coming back to the foreground re-reads the clock and retries sends
	useEffect(() => {
		if (!restKey) return;
		const interval = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(interval);
	}, [restKey]);
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			if (state !== "active") return;
			setNow(Date.now());
		});
		return () => subscription.remove();
	}, []);

	const sessionReady = local !== null || Boolean(sessionQuery.data);
	// Loaded or read back from the device copy; null when the session has no program day (or the
	// program is gone), undefined while it is unknown. A failed load with no device copy is ready too,
	// so the screen can say the program is missing instead of loading forever
	const programReady = programQuery.data !== undefined || programQuery.isError;
	// The server says the session no longer exists (deleted, or another account's): the device copy is stale
	const isGone =
		sync.isGone ||
		(!draft?.pending &&
			(sessionQuery.error as { code?: string } | null)?.code === "PGRST116");
	// Neither the server nor the device copy has the session or the program
	const isUnavailable =
		!isRestoring &&
		!(sessionReady && programQuery.data !== undefined) &&
		(sessionQuery.isError || programQuery.isError || waitedTooLong);

	return {
		/** The day's name, known before its exercises */
		name:
			local?.label ??
			sessionQuery.data?.program_day?.name ??
			sessionQuery.data?.label ??
			"Séance",
		isQuick,
		isLoading:
			!isUnavailable &&
			(isRestoring || !draft || !sessionReady || !programReady),
		isUnavailable,
		isGone,
		/** Finished before, elsewhere than in this draft */
		isDone:
			Boolean(sessionQuery.data?.is_done) &&
			draft !== null &&
			!draft.finishedAt &&
			!hasWork(draft),
		// The targets arrive after the exercises when they were never read on this phone
		targetsPending: lastPerformances.isLoading && !waitedTooLong,
		reload: () => queryClient.refetchQueries({ type: "active" }),
		day,
		/** The day's slots as they are done today: the variant's dose, and its movement for a routine */
		slots: isQuick ? quickSlots : slots,
		baseSlots,
		queue,
		draft,
		now,
		sync,
		slotOf,
		movementOf,
		targetOf,
		lastOf,
		entryOf,
		begin,
		complete,
		completeQuick,
		undo,
		noteFeel,
		skip,
		goTo,
		changeRest,
		stopRest,
		swap,
		alternativesOf,
		place,
		places: placesQuery.data ?? [],
		/** The place can still be changed: nothing is done yet, and the app opened the session */
		canChoosePlace: local !== null && draft !== null && !hasWork(draft),
		choosePlace,
		variantOf,
		isLevel,
		finish,
		abandon,
	};
}

export type GuidedSession = ReturnType<typeof useGuidedSession>;
