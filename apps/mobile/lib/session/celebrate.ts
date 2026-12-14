// The end of a session or of a « Routine express »: the trophies it won and the records it beat
// (lib/motivation/records.ts) in one sober alert with a success haptic, then `onDone`. Nothing to
// celebrate: `onDone` right away.
import * as Haptics from "expo-haptics";
import { Alert } from "react-native";

import { celebration } from "@/lib/motivation/records";
import { fetchNewRecords } from "@/lib/queries/records";

export async function celebrateSession(input: {
	sessionId: string;
	/** The trophies won, one line each */
	trophyLines: string[];
	onDone: () => void;
}) {
	const records = await fetchNewRecords(input.sessionId);
	const alert = celebration(input.trophyLines, records);
	if (!alert) {
		input.onDone();
		return;
	}
	Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
	Alert.alert(alert.title, alert.message, [
		{ text: "OK", onPress: input.onDone },
	]);
}
