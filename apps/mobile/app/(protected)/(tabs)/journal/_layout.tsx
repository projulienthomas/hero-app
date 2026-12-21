import { Stack } from "expo-router";

import { headerTitleStyle } from "@/lib/theme";

// « Tout voir », opened by a link, still has the questions under it
export const unstable_settings = { anchor: "index" };

// The tab's own stack, for its title: native tabs draw no header. Opaque like the signed-in stack.
export default function JournalStackLayout() {
	return (
		<Stack
			screenOptions={{
				headerShadowVisible: false,
				headerTitleStyle,
				headerTransparent: false,
			}}
		>
			<Stack.Screen name="index" options={{ title: "Journal" }} />
			<Stack.Screen name="all" options={{ title: "Tout voir" }} />
		</Stack>
	);
}
