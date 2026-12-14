import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import {
	NewSessionHeaderButton,
	NewSessionSheet,
} from "@/components/new-session-button";
import { ProgressSummary } from "@/components/progress-summary";
import { SessionHistory } from "@/components/session-history";
import { ViewPicker } from "@/components/view-picker";

const VIEWS = ["summary", "sessions"] as const;
type View = (typeof VIEWS)[number];
const LABELS: Record<View, string> = {
	summary: "Synthèse",
	sessions: "Séances",
};

// « Progrès »: the synthesis (pinned indicators, regularity, figures) and the history of the sessions,
// switched by a segmented control. `?view=sessions` opens on the history; "+" there starts a session.
export default function ProgressTab() {
	const router = useRouter();
	const params = useLocalSearchParams<{ view?: string }>();
	const [isSheetOpen, setIsSheetOpen] = useState(false);
	const view: View = params.view === "sessions" ? "sessions" : "summary";

	const picker = (
		<ViewPicker
			views={VIEWS}
			labels={LABELS}
			value={view}
			onChange={(next) => router.setParams({ view: next })}
		/>
	);

	return (
		<>
			<Stack.Screen
				options={{
					headerRight:
						view === "sessions"
							? () => (
									<NewSessionHeaderButton
										onPress={() => setIsSheetOpen(true)}
									/>
								)
							: undefined,
				}}
			/>
			{view === "sessions" ? (
				<SessionHistory header={picker} />
			) : (
				<ProgressSummary header={picker} />
			)}
			<NewSessionSheet
				isOpen={isSheetOpen}
				onClose={() => setIsSheetOpen(false)}
			/>
		</>
	);
}
