import { Stack } from "expo-router";

import { headerTitleStyle } from "@/lib/theme";

// The tab's own stack, for its title: native tabs draw no header. Opaque like the signed-in stack.
export default function ProgressStackLayout() {
	return (
		<Stack
			screenOptions={{
				headerShadowVisible: false,
				headerTitleStyle,
				headerTransparent: false,
			}}
		>
			<Stack.Screen name="index" options={{ title: "Progrès" }} />
			<Stack.Screen name="sessions" options={{ title: "Mes séances" }} />
		</Stack>
	);
}
