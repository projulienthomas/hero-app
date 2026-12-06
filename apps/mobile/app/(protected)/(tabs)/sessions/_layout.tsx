import { Stack } from "expo-router";

// The tab's own stack, for its title: native tabs draw no header. Opaque like the signed-in stack.
export default function SessionsStackLayout() {
	return (
		<Stack
			screenOptions={{
				headerShadowVisible: true,
				headerTransparent: false,
			}}
		>
			<Stack.Screen name="index" options={{ title: "Séances" }} />
		</Stack>
	);
}
