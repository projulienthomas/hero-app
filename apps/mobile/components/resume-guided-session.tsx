import { useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { Alert, AppState } from "react-native";

import {
	finishDraft,
	isInProgress,
	isStale,
	type SessionDraft,
} from "@/lib/session/draft";
import {
	allDrafts,
	restoreDrafts,
	updateDraft,
} from "@/lib/session/draft-storage";
import { abandonSession, needsSync, syncAll } from "@/lib/session/session-sync";

// Once per launch. Kept on globalThis so a dev reload (Fast Refresh) does not ask again.
const launch = globalThis as { heroResumeChecked?: boolean };

/** While something is left to send, tried again this often with the app open */
const RETRY_MS = 20_000;

// Mounted signed in, whatever the screen: sends what the phone holds of the sessions (at launch, when the
// app comes back, and again while something is left), and offers to take up the session a killed app
// left in the middle. One untouched for hours can be saved as it is, or abandoned (ADR-0002).
export function ResumeGuidedSession() {
	const router = useRouter();
	const segments = useSegments();
	// Already on the session's screen (deep link, or the app reopened there): nothing to offer
	const onSessionScreen = segments.some(
		(s) => s === "guided-session" || s === "quick-session",
	);

	const offer = (draft: SessionDraft) => {
		const resume = {
			text: "Reprendre",
			onPress: () =>
				router.push({
					pathname: draft.session?.isQuick
						? "/(protected)/quick-session"
						: "/(protected)/guided-session",
					params: { sessionId: draft.sessionId },
				}),
		};
		const name = draft.session?.label ?? "Ta séance";
		if (!isStale(draft, new Date())) {
			Alert.alert("Reprendre la séance ?", `${name} n’est pas terminée.`, [
				{ text: "Plus tard", style: "cancel" },
				resume,
			]);
			return;
		}
		// What to send of an older build's draft is only known by its program: it can only be resumed
		const canFinish = Object.values(draft.exercises).every(
			(exercise) =>
				exercise.sentRevision === exercise.revision || draft.payloads,
		);
		Alert.alert(
			"Séance pas terminée",
			`${name} est restée ouverte. Ce que tu as fait est gardé.`,
			[
				...(canFinish
					? [
							{
								text: "Terminer et garder",
								onPress: () => {
									// It ended with its last change, not now
									updateDraft(draft.sessionId, (current) =>
										finishDraft(current, [], new Date(current.updatedAt)),
									);
									syncAll();
								},
							},
						]
					: []),
				resume,
				{
					text: "Abandonner",
					style: "destructive" as const,
					onPress: () =>
						Alert.alert(
							"Abandonner la séance ?",
							"Ce que tu as noté pendant cette séance sera supprimé.",
							[
								{ text: "Annuler", style: "cancel" },
								{
									text: "Abandonner",
									style: "destructive",
									onPress: () => abandonSession(draft.sessionId),
								},
							],
						),
				},
			],
		);
	};

	useEffect(() => {
		const isLaunch = !launch.heroResumeChecked;
		launch.heroResumeChecked = true;
		restoreDrafts().then(() => {
			syncAll();
			if (!isLaunch || onSessionScreen) return;
			const draft = allDrafts()
				.filter(isInProgress)
				.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
			if (draft) offer(draft);
		});

		const subscription = AppState.addEventListener("change", (state) => {
			if (state === "active") syncAll();
		});
		const retry = setInterval(() => {
			if (AppState.currentState === "active" && allDrafts().some(needsSync))
				syncAll();
		}, RETRY_MS);
		return () => {
			subscription.remove();
			clearInterval(retry);
		};
	}, []);

	return null;
}
