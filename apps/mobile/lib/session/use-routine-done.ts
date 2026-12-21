import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { useAuth } from "@/context/supabase-provider";
import { presetPlace, resolveDay } from "@/lib/equipment/resolve";
import { dayKeyOf } from "@/lib/journal/dates";
import { slotWithMovementSettings } from "@/lib/movement-settings";
import { watchHolds } from "@/lib/motivation/regularity";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import {
	currentPathways,
	overviewOf,
	stageLinks,
} from "@/lib/pathway/overview";
import { doseText } from "@/lib/program/dose-text";
import { useMovementSettings } from "@/lib/queries/movements";
import { usePathwayData } from "@/lib/queries/pathways";
import { useLastPlaceId, usePlaces } from "@/lib/queries/places";
import { useProgram } from "@/lib/queries/programs";

import { createDraft } from "./draft";
import { allDrafts, getDraft, putDraft, restoreDrafts } from "./draft-storage";
import {
	asPlannedDraft,
	isRoutineSession,
	nextRoutineId,
	routineState,
} from "./routine-done";
import { syncSession } from "./session-sync";
import { useStartSession } from "./use-start-session";

/** « Fait comme prévu » for a program day: where it stands today, and noting it or taking it back */
export function useRoutineDone(dayId: string) {
	const { session } = useAuth();
	const startSession = useStartSession();
	const [now, setNow] = useState(() => new Date());
	const today = dayKeyOf(now);
	// What the phone has not sent yet is known once its drafts are read back
	const [isRestored, setIsRestored] = useState(false);

	const data = usePathwayData(today);
	const programs = data.programs.data ?? [];
	const program =
		programs.find((item) => item.program_days.some((d) => d.id === dayId)) ??
		null;
	const programDetail = useProgram(program?.id ?? null);
	const day =
		programDetail.data?.program_days.find((d) => d.id === dayId) ?? null;
	const settings = useMovementSettings().data ?? new Map();
	const places = usePlaces();
	const lastPlaceId = useLastPlaceId();
	const place = presetPlace(places.data ?? [], lastPlaceId.data ?? null);
	const slots = (day?.slots ?? []).map((slot) =>
		slotWithMovementSettings(slot, settings),
	);

	const rows = data.sessions.data;
	const pathways = data.pathways.data;
	const indicators = data.indicators.data;
	const entries = data.entries.data;
	// Without one of these, a watch rule or a session already noted could be missed: nothing is offered
	const isReady =
		isRestored &&
		day !== null &&
		rows !== undefined &&
		pathways !== undefined &&
		indicators !== undefined &&
		entries !== undefined;

	const links = stageLinks(pathways ?? [], today);
	const followed = currentPathways(pathways ?? []).map((pathway) => ({
		overview: overviewOf(
			pathway,
			{
				today,
				indicators: indicators ?? [],
				entries: entries ?? [],
				sessions: sessionFacts(rows ?? []),
				programDays: criteriaDays(programs),
				performances: data.performances,
			},
			data.snoozes,
		),
	}));
	const state =
		isReady && slots.length > 0
			? routineState({
					day: {
						id: dayId,
						isQuick: day.execution_mode === "quick",
						changedAt: [
							day.updated_at,
							...slots.map((slot) => slot.updated_at),
						].reduce((a, b) => (new Date(a) > new Date(b) ? a : b)),
					},
					active:
						activeDays(programs, links.stageDays, links.states).find(
							(item) => item.id === dayId,
						) ?? null,
					sessions: rows,
					watchHolds: watchHolds(followed),
					needsVariant: resolveDay(slots, place).some(
						(choice, index) => choice.movementId !== slots[index].movement.id,
					),
					now,
				})
			: null;

	useEffect(() => {
		restoreDrafts().then(() => setIsRestored(true));
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") setNow(new Date());
		});
		return () => subscription.remove();
	}, []);
	const changesAt = state?.changesAt ?? null;
	useEffect(() => {
		if (changesAt === null) return;
		const timer = setTimeout(
			() => setNow(new Date()),
			Math.max(1000, changesAt - Date.now() + 500),
		);
		return () => clearTimeout(timer);
	}, [changesAt]);

	const confirm = () => {
		if (!day || !session) return false;
		const at = new Date();
		const date = dayKeyOf(at);
		// Read when tapped, not when drawn: a second tap before the next render finds the first
		const drafts = allDrafts().filter((draft) =>
			isRoutineSession(draft.sessionId, dayId),
		);
		const wasNoted = drafts.some(
			(draft) =>
				!draft.discarded &&
				draft.finishedAt &&
				!rows?.some((row) => row.id === draft.sessionId) &&
				dayKeyOf(new Date(draft.finishedAt)) === date,
		);
		if (wasNoted) return false;
		const sessionId = nextRoutineId(
			dayId,
			date,
			new Set([
				...(rows ?? []).map((row) => row.id),
				...drafts.map((draft) => draft.sessionId),
			]),
		);
		putDraft(
			asPlannedDraft(
				sessionId,
				{
					ownerId: session.user.id,
					dayId,
					programId: program?.id ?? null,
					label: day.name,
					placeId: null,
					isQuick: true,
				},
				at,
			),
		);
		setNow(at);
		syncSession(sessionId);
		return true;
	};

	/** Takes back what was noted in one tap: hidden at once, deleted as soon as the server answers */
	const undo = (sessionId: string) => {
		const draft = getDraft(sessionId) ?? createDraft(sessionId, new Date());
		if (Object.keys(draft.exercises).length > 0) return;
		putDraft({ ...draft, discarded: true });
		setNow(new Date());
		syncSession(sessionId);
	};

	return {
		state,
		name: day?.name ?? "",
		now,
		/** What one tap says was done, exercise by exercise */
		doses: slots.map((slot) => ({
			id: slot.id,
			name: slot.movement.name,
			dose: doseText(slot.set_prescriptions, slot.movement.measure, {
				unilateral: slot.movement.unilateral,
			}),
		})),
		confirm,
		undo,
		/** Opens its screen: nothing is written by looking */
		look: () => day && startSession.start({ id: dayId, name: day.name }),
		resume: startSession.open,
	};
}
