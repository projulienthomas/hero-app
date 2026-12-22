import { Stack } from "expo-router";
import { useState } from "react";

import {
	NewSessionHeaderButton,
	NewSessionSheet,
} from "@/components/new-session-button";
import { SessionHistory } from "@/components/session-history";

// « Mes séances »: what was done, newest first. "+" starts a session, the program's or a free one.
export default function SessionsScreen() {
	const [isSheetOpen, setIsSheetOpen] = useState(false);

	return (
		<>
			<Stack.Screen
				options={{
					headerTitle: "Mes séances",
					headerRight: () => (
						<NewSessionHeaderButton onPress={() => setIsSheetOpen(true)} />
					),
				}}
			/>
			<SessionHistory onNewSession={() => setIsSheetOpen(true)} />
			<NewSessionSheet
				isOpen={isSheetOpen}
				onClose={() => setIsSheetOpen(false)}
			/>
		</>
	);
}
