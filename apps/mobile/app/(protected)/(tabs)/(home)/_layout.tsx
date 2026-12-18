import { Stack } from "expo-router";

// The tab's own stack, for its title: native tabs draw no header. Opaque like the signed-in stack.
export default function HomeStackLayout() {
	return (
		<Stack
			screenOptions={{
				headerShadowVisible: false,
				headerTransparent: false,
			}}
		>
			<Stack.Screen name="index" options={{ title: "Aujourd’hui" }} />
		</Stack>
	);
}
