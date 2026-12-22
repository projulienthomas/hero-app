import { useLocalSearchParams } from "expo-router";

import { SessionRun } from "@/components/session-run";

// A « Routine express » (program_days.execution_mode = 'quick'): the same screen, one step per exercise
export default function QuickSession() {
	const params = useLocalSearchParams<{ sessionId: string }>();
	return <SessionRun key={params.sessionId} sessionId={params.sessionId} />;
}
