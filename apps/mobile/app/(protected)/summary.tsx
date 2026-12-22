import { Stack } from "expo-router";

import { ProgressSummary } from "@/components/progress-summary";

// « Progrès » over the tabs, opened from Programme: everything of the past (sessions, curves, days),
// the export and the settings are reached from here, whatever the tab bar shows
export default function SummaryScreen() {
	return (
		<>
			<Stack.Screen options={{ headerTitle: "Progrès" }} />
			<ProgressSummary />
		</>
	);
}
