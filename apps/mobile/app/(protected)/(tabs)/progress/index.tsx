import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";

import { ProgressSummary } from "@/components/progress-summary";

// « Progrès »: is it going better? The history of the sessions is a screen above it (sessions.tsx);
// `?view=sessions`, the address it had, still opens it.
export default function ProgressTab() {
	const router = useRouter();
	const { view } = useLocalSearchParams<{ view?: string }>();

	useEffect(() => {
		if (view !== "sessions") return;
		// Cleared first: coming back from the history stays on Progrès
		router.setParams({ view: undefined });
		router.push("/progress/sessions");
	}, [view]);

	return <ProgressSummary />;
}
