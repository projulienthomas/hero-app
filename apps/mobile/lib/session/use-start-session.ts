import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { useAuth } from "@/context/supabase-provider";
import { useCreateSession, useLastSession } from "@/lib/queries/sessions";

/** A program day to start a session from; null starts a free session outside the program */
export type StartDay = { id: string; name: string } | null;

// Starts a session and opens it. The body weight starts from the last session's (editable on the
// session screen). Used by the new session button and the home screen.
export function useStartSession() {
	const { session } = useAuth();
	const router = useRouter();
	const createSession = useCreateSession();
	const lastSession = useLastSession();

	const start = (day: StartDay, options: { onStarted?: () => void } = {}) => {
		if (!session || createSession.isPending) return;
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

	return {
		start,
		isPending: createSession.isPending,
		/** The day being started, to show its progress; undefined when nothing is starting */
		pendingDayId: createSession.isPending
			? (createSession.variables?.dayId ?? null)
			: undefined,
	};
}
