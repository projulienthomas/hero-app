import { Stack, useRouter } from "expo-router";
import { Button } from "heroui-native";
import { View } from "react-native";

import { H1, Muted } from "@/components/ui/typography";
import { useAuth } from "@/context/supabase-provider";

export default function NotFound() {
	const router = useRouter();
	const { session } = useAuth();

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
			{/* Signed out, "/" is guarded and would be this screen again: welcome is the home */}
			<Button onPress={() => router.replace(session ? "/" : "/welcome")}>
				<Button.Label>Revenir à l’accueil</Button.Label>
			</Button>
		</View>
	);
}
