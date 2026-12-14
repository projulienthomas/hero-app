import { useIsRestoring } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import {
	DEFAULT_INCREMENT,
	roundToIncrement,
	warmupRamp,
	type SetTarget,
} from "@/lib/progression/engine";
import { fitTargets, isBandLevel } from "@/lib/equipment/loads";
import {
	resolveDay,
	resolveSlot,
	swapsOf,
	variantBadge,
} from "@/lib/equipment/resolve";
import { prescriptionTemplate } from "@/lib/equipment/template";
import { alternativeDone, slotWithVariantDose } from "@/lib/equipment/variant";
import { performanceHistory } from "@/lib/progression/history";
import { DEFAULT_SET_COUNT, targetsFor } from "@/lib/progression/slot-targets";
import { queryClient } from "@/lib/queries/client";
import { useLastPerformances } from "@/lib/queries/exercises";
import { lastPerformedSets } from "@/lib/logged-sets";
import { slotWithMovementSettings } from "@/lib/movement-settings";
import { useMovementSettings } from "@/lib/queries/movements";
import { usePlaces } from "@/lib/queries/places";
import { useProgram } from "@/lib/queries/programs";
import { useSession, useUpdateSession } from "@/lib/queries/sessions";
import {
	hasNoLoad,
	type Movement,
	type Slot,
	type Trophy,
} from "@/lib/queries/types";

import {
	applyPlaceSwaps,
	completeStep,
	createDraft,
	currentIndex,
	exercisesToSend,
	goToStep,
	hasUnsent,
	isFinished,
	markSent,
	setExerciseFeel,
	setRest,
	sidesInDraft,
	skipLoggedElsewhere,
	skipStep,
	swapMovement,
	type SessionDraft,
} from "./draft";
import type { Feel } from "./feel";
import { loadDraft, saveDraft } from "./draft-storage";
import { adjustRest, type RestTimer } from "./rest";
import { scheduleRestNotification } from "./rest-notification";
import { createSendGate } from "./send-gate";
import { dropDraft, useFinishSession } from "./use-finish-session";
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

/**
 * State of a guided session: the day's set queue, the draft kept on the device, the rest timer and
 * the writes to the server (one logged exercise per slot, retried until confirmed). ADR-0002.
 */
export function useGuidedSession(sessionId: string) {
	const sessionQuery = useSession(sessionId);
	// The program of the session's day, whichever program is active: a session of another program runs
	// the same way, and resuming a draft does not depend on the profile
	const programQuery = useProgram(
		sessionQuery.data?.program_day?.program_id ?? null,
	);
	const settingsQuery = useMovementSettings();
	const placesQuery = usePlaces();
	const updateSession = useUpdateSession();
	const finishing = useFinishSession();
	// The device copy of the queries is being read back (lib/queries/persist.ts)
	const isRestoring = useIsRestoring();

	const day =
		programQuery.data?.program_days.find(
			(d) => d.id === sessionQuery.data?.program_day_id,
		) ?? null;
	// The user's settings for library movements: sides and load step
	const settings = settingsQuery.data ?? new Map();
	const baseSlots = (day?.slots ?? []).map((slot) =>
		slotWithMovementSettings(slot, settings),
	);
	// Where the session is done (ADR-0013): its equipment picks the variants and rounds the targets
	const placeId = sessionQuery.data?.place_id ?? null;
	const place =
		(placesQuery.data ?? []).find((item) => item.id === placeId) ?? null;

	const [draft, setDraft] = useState<SessionDraft | null>(null);
	const [now, setNow] = useState(() => Date.now());
	const [sendError, setSendError] = useState<string | null>(null);
	const [isSending, setIsSending] = useState(false);
	const [waitedTooLong, setWaitedTooLong] = useState(false);
	const draftRef = useRef<SessionDraft | null>(null);
	// One send at a time; finishing waits for the one in flight (send-gate.ts)
	const gateRef = useRef(createSendGate());
	// Every trophy unlocked by this screen's sends, for the alert when the session is finished
	const trophiesRef = useRef<Trophy[]>([]);
	// False once the screen is gone: a request still running must not write the draft back
	const mountedRef = useRef(true);

	const swaps = draft?.swaps ?? {};
	// Each slot with the dose of the variant done today, when it has its own
	const slots = baseSlots.map((slot) =>
		slotWithVariantDose(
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
		const slot = slotOf(step);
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
	const queue = buildSetQueue(slotQueue);

	// Every change goes through here: state, then device storage
	const apply = (change: (current: SessionDraft) => SessionDraft) => {
		if (!draftRef.current) return;
		const next = change(draftRef.current);
		draftRef.current = next;
		setDraft(next);
		// A rest may have just started: render it from the current clock, not the last tick
		setNow(() => Date.now());
		saveDraft(next).catch((error) =>
			console.warn("Guided session draft:", error),
		);
	};

	const slotOf = (step: QueueStep) =>
		slots.find((slot) => slot.id === step.slotId) ?? null;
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
		if (step.kind !== "working") return null;
		return workingTargets(slot)?.[step.setIndex] ?? null;
	};

	const alternativesOf = (step: QueueStep) => {
		const slot = slotOf(step);
		return slot
			? [slot.movement, ...slot.alternatives.map((a) => a.movement)]
			: [];
	};

	// Sends the exercises ready to go; never throws, the error is kept in sendError
	const sendNow = async (options: { includeIncomplete?: boolean }) => {
		if (!draftRef.current) return;
		const payloads = exercisesToSend(draftRef.current, queue, options);
		if (payloads.length === 0) return;
		setIsSending(true);
		try {
			for (const payload of payloads) {
				const trophies = await finishing.sendExercise(sessionId, payload);
				// The screen left, or the draft dropped (session finished, discarded or deleted) while the
				// request ran: nothing to record, and the draft must not be written back
				if (!mountedRef.current || !draftRef.current) return;
				trophiesRef.current = [...trophiesRef.current, ...trophies];
				apply((current) => markSent(current, payload.slotId, payload.revision));
			}
			setSendError(null);
		} catch (error) {
			if (!mountedRef.current) return;
			setSendError(error instanceof Error ? error.message : "Envoi impossible");
		} finally {
			if (mountedRef.current) setIsSending(false);
		}
	};
	// Automatic: dropped while a send runs, which picks up the next change itself
	const send = async () => {
		await gateRef.current.tryRun(() => sendNow({}));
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
		);
	};
	// The effort and the ressenti noted at the end of a slot's exercise: it is sent again with them
	const noteFeel = (
		slotId: string,
		values: { effort: number | null; feel: Feel | null },
	) => apply((current) => setExerciseFeel(current, slotId, values, new Date()));
	const skip = (index: number) =>
		apply((current) => skipStep(current, queue, index, new Date()));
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
			return swapMovement(
				current,
				queue,
				slotId,
				slot && movementId !== slot.movement_id ? movementId : null,
				new Date(),
			);
		});

	// Waits for the send in flight, sends what is left, then closes the session. Not closed when
	// something could not be sent. The trophies are every one this screen's sends unlocked, those of
	// this last send included.
	const finish = async (): Promise<{ closed: boolean; trophies: Trophy[] }> => {
		await gateRef.current.runAfter(() => sendNow({ includeIncomplete: true }));
		const trophies = trophiesRef.current;
		if (!draftRef.current || hasUnsent(draftRef.current)) {
			return { closed: false, trophies };
		}
		const session = sessionQuery.data;
		if (!session) return { closed: false, trophies };
		// The same end time as a session finished from its screen (use-finish-session.ts)
		await finishing.markDone(session);
		// Closed: later changes (a late confirmation, an effect) must not write the draft back
		draftRef.current = null;
		await dropDraft(sessionId);
		return { closed: true, trophies };
	};

	const discard = async () => {
		draftRef.current = null;
		await dropDraft(sessionId);
	};

	useEffect(() => {
		const timer = setTimeout(() => setWaitedTooLong(true), LOAD_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [sessionId]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	// Load the draft of this session, or start one
	useEffect(() => {
		let cancelled = false;
		loadDraft(sessionId).then((stored) => {
			if (cancelled) return;
			const initial = stored ?? createDraft(sessionId, new Date());
			draftRef.current = initial;
			setDraft(initial);
			if (!stored) saveDraft(initial).catch(() => {});
		});
		return () => {
			cancelled = true;
		};
	}, [sessionId]);

	// The variants of the session's place, put in the draft once the day and the place are known
	const placeReady =
		day !== null &&
		sessionQuery.data !== undefined &&
		(placeId === null || placesQuery.data !== undefined);
	useEffect(() => {
		if (!draftRef.current || draftRef.current.placeApplied || !placeReady)
			return;
		const placeSwaps = swapsOf(resolveDay(baseSlots, place));
		apply((current) => applyPlaceSwaps(current, queue, placeSwaps, new Date()));
	}, [placeReady, draft === null]);

	// Record when the guided session started
	const startedAt = sessionQuery.data?.started_at;
	const draftStartedAt = draft?.startedAt;
	useEffect(() => {
		if (!sessionQuery.data || startedAt || !draftStartedAt) return;
		updateSession.mutate({
			id: sessionId,
			changes: { started_at: draftStartedAt },
		});
	}, [sessionQuery.data, startedAt, draftStartedAt]);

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
		if (!draftRef.current || loggedElsewhere.length === 0 || queue.length === 0)
			return;
		const next = skipLoggedElsewhere(
			draftRef.current,
			queue,
			loggedElsewhere,
			new Date(),
		);
		if (next !== draftRef.current) apply(() => next);
	}, [loggedElsewhereKey, queue.length, draft === null]);

	// Write each exercise as soon as its slot is done
	useEffect(() => {
		if (draft && day) send();
	}, [draft, day]);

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
			send();
		});
		return () => subscription.remove();
	}, [day]);

	const sessionReady = Boolean(sessionQuery.data);
	// Loaded or read back from the device copy; null when the session has no program day (or the
	// program is gone), undefined while it is unknown. A failed load with no device copy is ready too,
	// so the screen can say the program is missing instead of loading forever
	const programReady = programQuery.data !== undefined || programQuery.isError;
	// The server says the session no longer exists (deleted, or another account's): the device copy is stale
	const isGone =
		(sessionQuery.error as { code?: string } | null)?.code === "PGRST116";
	// Neither the server nor the device copy has the session or the program
	const isUnavailable =
		!isRestoring &&
		!(sessionReady && programReady) &&
		(sessionQuery.isError || programQuery.isError || waitedTooLong);

	return {
		isLoading:
			!isUnavailable &&
			(isRestoring ||
				!sessionReady ||
				!programReady ||
				(lastPerformances.isLoading && !waitedTooLong) ||
				(settingsQuery.isLoading && !waitedTooLong) ||
				!draft),
		isUnavailable,
		isGone,
		// Past the wait, the screen renders while the last performances may still arrive
		targetsPending: lastPerformances.isLoading,
		reload: () => queryClient.refetchQueries({ type: "active" }),
		session: sessionQuery.data ?? null,
		day,
		queue,
		draft,
		now,
		isFinished: draft ? isFinished(draft, queue) : false,
		unsentCount: draft ? exercisesToSend(draft, queue).length : 0,
		hasUnsent: draft ? hasUnsent(draft) : false,
		isSending,
		sendError,
		slotOf,
		movementOf,
		targetOf,
		lastOf,
		complete,
		noteFeel,
		skip,
		goTo,
		changeRest,
		stopRest,
		swap,
		alternativesOf,
		place,
		variantOf,
		isLevel,
		retry: () => send(),
		finish,
		discard,
	};
}
