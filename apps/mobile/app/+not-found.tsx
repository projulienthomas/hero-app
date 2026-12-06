import { Stack, useRouter } from "expo-router";
import { Button } from "heroui-native";
import { View } from "react-native";

import { H1, Muted } from "@/components/ui/typography";

export default function NotFound() {
	const router = useRouter();

	return (
		<View className="flex flex-1 items-center justify-center bg-background p-4 gap-y-4">
			<Stack.Screen
				options={{
					headerShown: true,
					title: "Introuvable",
					headerBackButtonDisplayMode: "minimal",
				}}
			/>
			<H1 className="text-center">404</H1>
			<Muted className="text-center">Cette page est introuvable.</Muted>
			{/* Signed out, the root guard sends "/" on to the welcome screen */}
			<Button onPress={() => router.replace("/")}>
				<Button.Label>Revenir à l’accueil</Button.Label>
			</Button>
		</View>
	);
}
