import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Alert } from "react-native";

import { useAuth } from "@/context/supabase-provider";
import { presetPlace } from "@/lib/equipment/resolve";
import { dayKeyOf } from "@/lib/journal/dates";
import { useLastPlaceId, usePlaces } from "@/lib/queries/places";
import { prefetchProgram, usePrograms } from "@/lib/queries/programs";
import { useCreateSession, useLastSession } from "@/lib/queries/sessions";

import { createLocalDraft, isInProgress } from "./draft";
import { allDrafts, getDraft, putDraft } from "./draft-storage";

/** A program day to start a session from; null starts a free session outside the program */
export type StartDay = { id: string; name: string } | null;

export type StartOptions = {
	/** Called as the session opens: closes the sheet it was started from */
	onStarted?: () => void;
};

/** A second tap on the button while the screen slides in opens nothing more */
const DOUBLE_TAP_MS = 800;
let lastOpenedAt = 0;

// Opens a session. A program day opens its screen at once, with nothing written: it shows what is to
// be done, and the session only exists from its first set (ADR-0002). A day already started today is
// taken up where it was. A free session has nothing to show first: it is created, then opened.
export function useStartSession() {
	const { session } = useAuth();
	const router = useRouter();
	const createSession = useCreateSession();
	const lastSession = useLastSession();
	const programs = usePrograms();
	const places = usePlaces();
	const lastPlaceId = useLastPlaceId();

	// The days that can be started are read ahead: their screen opens without waiting, even offline
	const programIds = (programs.data ?? [])
		.filter((program) => !program.archived_at)
		.map((program) => program.id);
	useEffect(() => {
		for (const id of programIds) prefetchProgram(id);
	}, [programIds.join()]);

	/** Opens a session where it stands: its next set when this phone runs it, else its screen */
	const open = (sessionId: string) => {
		const draft = getDraft(sessionId);
		if (!draft) {
			router.push(`/session/${sessionId}`);
			return;
		}
		router.push({
			pathname: draft.session?.isQuick
				? "/(protected)/quick-session"
				: "/(protected)/guided-session",
			params: { sessionId },
		});
	};

	const startDay = (day: NonNullable<StartDay>, ownerId: string) => {
		if (Date.now() - lastOpenedAt < DOUBLE_TAP_MS) return;
		lastOpenedAt = Date.now();
		const now = new Date();
		const started = allDrafts().find(
			(draft) =>
				isInProgress(draft) &&
				draft.session?.dayId === day.id &&
				dayKeyOf(new Date(draft.session.dateSession)) === dayKeyOf(now),
		);
		if (started) {
			open(started.sessionId);
			return;
		}
		const program = (programs.data ?? []).find((item) =>
			item.program_days.some((d) => d.id === day.id),
		);
		const sessionId = randomUUID();
		putDraft(
			createLocalDraft(
				sessionId,
				{
					ownerId,
					dayId: day.id,
					programId: program?.id ?? null,
					label: day.name,
					placeId:
						presetPlace(places.data ?? [], lastPlaceId.data ?? null)?.id ??
						null,
					isQuick:
						program?.program_days.find((d) => d.id === day.id)
							?.execution_mode === "quick",
				},
				now,
			),
		);
		open(sessionId);
	};

	const startFree = (ownerId: string, options: StartOptions) => {
		if (createSession.isPending) return;
		createSession.mutate(
			{
				ownerId,
				dayId: null,
				label: "Séance libre",
				bodyWeight: lastSession.data?.body_weight ?? 0,
			},
			{
				onSuccess: (created) => {
					options.onStarted?.();
					router.push(`/session/${created.id}`);
				},
				onError: (error) =>
					Alert.alert(
						"Erreur",
						error.message || "Impossible de créer la séance.",
					),
			},
		);
	};

	const start = (day: StartDay, options: StartOptions = {}) => {
		if (!session) return;
		if (day === null) {
			startFree(session.user.id, options);
			return;
		}
		options.onStarted?.();
		startDay(day, session.user.id);
	};

	return {
		start,
		open,
		/** Only a free session waits for the server */
		isPending: createSession.isPending,
		/** null while a free session is created, undefined otherwise: a day never waits */
		pendingDayId: createSession.isPending ? null : undefined,
	};
}
