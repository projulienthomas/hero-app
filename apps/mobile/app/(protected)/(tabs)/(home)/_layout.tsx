import { Stack } from "expo-router";

import { headerTitleStyle } from "@/lib/theme";

// The tab's own stack, for its title: native tabs draw no header. Opaque like the signed-in stack.
export default function HomeStackLayout() {
	return (
		<Stack
			screenOptions={{
				headerShadowVisible: false,
				headerTitleStyle,
				headerTransparent: false,
			}}
		>
			<Stack.Screen name="index" options={{ title: "Aujourd’hui" }} />
			<Stack.Screen name="short-day" options={{ title: "3 minutes" }} />
			<Stack.Screen name="hard-day" options={{ title: "Journée difficile" }} />
			<Stack.Screen name="details" options={{ title: "Vue détaillée" }} />
		</Stack>
	);
}
