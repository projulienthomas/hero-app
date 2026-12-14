import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { useAuth } from "@/context/supabase-provider";
import { usePrograms } from "@/lib/queries/programs";
import { useCreateSession, useLastSession } from "@/lib/queries/sessions";

/** A program day to start a session from; null starts a free session outside the program */
export type StartDay = { id: string; name: string } | null;

// Starts a session and opens it. The body weight starts from the last session's (editable on the
// session screen). A day run as a « Routine express » opens its checklist instead of the session
// screen, and asks nothing first. Used by the new session button and the home screen.
export function useStartSession() {
	const { session } = useAuth();
	const router = useRouter();
	const createSession = useCreateSession();
	const lastSession = useLastSession();
	const programs = usePrograms();

	const start = (day: StartDay, options: { onStarted?: () => void } = {}) => {
		if (!session || createSession.isPending) return;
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
			},
			{
				onSuccess: (created) => {
					options.onStarted?.();
					if (isQuick)
						router.push({
							pathname: "/(protected)/quick-session",
							params: { sessionId: created.id },
						});
					else router.push(`/session/${created.id}`);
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
