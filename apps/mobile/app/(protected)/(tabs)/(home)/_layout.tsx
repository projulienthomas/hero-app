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
			{/* The screen draws its own title (components/dashboard/header.tsx); this one names the back button
			    of the screens pushed from it */}
			<Stack.Screen
				name="index"
				options={{ title: "Aujourd’hui", headerShown: false }}
			/>
			<Stack.Screen name="short-day" options={{ title: "3 minutes" }} />
			<Stack.Screen name="hard-day" options={{ title: "Journée difficile" }} />
			<Stack.Screen name="details" options={{ title: "Vue détaillée" }} />
		</Stack>
	);
}
