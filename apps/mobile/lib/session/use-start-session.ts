import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { useAuth } from "@/context/supabase-provider";
import { usePlaces } from "@/lib/queries/places";
import { usePrograms } from "@/lib/queries/programs";
import { useCreateSession, useLastSession } from "@/lib/queries/sessions";

/** A program day to start a session from; null starts a free session outside the program */
export type StartDay = { id: string; name: string } | null;

/**
 * placeId: where the session is done, once « Où es-tu ? » answered (null: no place said). Left out, a
 * day of a user who has places asks first.
 */
export type StartOptions = { onStarted?: () => void; placeId?: string | null };

// Starts a session and opens it. The body weight starts from the last session's (editable on the
// session screen). A program day opens straight on the guided session, above the session screen; a
// day run as a « Routine express » opens its checklist; a free session opens the session screen. A user with places (ADR-0013) is asked « Où es-tu ? » first, for a program day: the sheet
// (app/(protected)/session-place.tsx) starts it with the place. Used by the new session button, the
// home screen and that sheet.
export function useStartSession() {
	const { session } = useAuth();
	const router = useRouter();
	const createSession = useCreateSession();
	const lastSession = useLastSession();
	const programs = usePrograms();
	const places = usePlaces();

	const start = (day: StartDay, options: StartOptions = {}) => {
		if (!session || createSession.isPending) return;
		if (
			day !== null &&
			options.placeId === undefined &&
			(places.data ?? []).length > 0
		) {
			options.onStarted?.();
			router.push({
				pathname: "/(protected)/session-place",
				params: { dayId: day.id, dayName: day.name },
			});
			return;
		}
		const isQuick =
			day !== null &&
			(programs.data ?? []).some((program) =>
				program.program_days.some(
					(d) => d.id === day.id && d.execution_mode === "quick",
				),
			);
		createSession.mutate(
			{
				ownerId: session.user.id,
				dayId: day?.id ?? null,
				label: day?.name ?? "Séance libre",
				bodyWeight: lastSession.data?.body_weight ?? 0,
				placeId: options.placeId ?? null,
			},
			{
				onSuccess: (created) => {
					options.onStarted?.();
					if (isQuick)
						router.push({
							pathname: "/(protected)/quick-session",
							params: { sessionId: created.id },
						});
					else if (day === null) router.push(`/session/${created.id}`);
					else {
						// The session screen goes under the guided session: going back from it, or finishing
						// it, lands there. The two pushes are applied in order (expo-router's routing queue).
						router.push(`/session/${created.id}`);
						router.push({
							pathname: "/(protected)/guided-session",
							params: { sessionId: created.id },
						});
					}
				},
				onError: (error) =>
					Alert.alert(
						"Erreur",
						error.message || "Impossible de créer la séance.",
					),
			},
		);
	};

	return {
		start,
		isPending: createSession.isPending,
		/** The day being started, to show its progress; undefined when nothing is starting */
		pendingDayId: createSession.isPending
			? (createSession.variables?.dayId ?? null)
			: undefined,
	};
}
