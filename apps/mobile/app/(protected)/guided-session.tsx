import { useLocalSearchParams } from "expo-router";

import { SessionRun } from "@/components/session-run";

// A session done set by set, with its rests. The id is the one chosen when it was opened: the server may
// not have it yet.
export default function GuidedSession() {
	const params = useLocalSearchParams<{ sessionId: string }>();
	return <SessionRun key={params.sessionId} sessionId={params.sessionId} />;
}
