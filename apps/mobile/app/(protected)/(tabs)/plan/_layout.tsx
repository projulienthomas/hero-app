import { Stack } from "expo-router";

import { headerTitleStyle } from "@/lib/theme";

// The tab's own stack, for its title: native tabs draw no header. Opaque like the signed-in stack.
export default function PlanStackLayout() {
	return (
		<Stack
			screenOptions={{
				headerShadowVisible: false,
				headerTitleStyle,
				headerTransparent: false,
			}}
		>
			{/* The screen draws its own title (PlanTitle in components/plan-overview.tsx), like Aujourd’hui;
			    this one names the back button of the screens pushed from it */}
			<Stack.Screen
				name="index"
				options={{ title: "Programme", headerShown: false }}
			/>
		</Stack>
	);
}
