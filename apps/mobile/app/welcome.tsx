import { useRouter } from "expo-router";
import React from "react";
import { View } from "react-native";

import { Image } from "@/components/image";
import { Screen } from "@/components/screen";
import { Button } from "heroui-native";
import { Text } from "@/components/ui/text";
import { Muted } from "@/components/ui/typography";
import { useColorScheme } from "@/lib/useColorScheme";

export default function WelcomeScreen() {
	const router = useRouter();
	const { colorScheme } = useColorScheme();
	const appIcon =
		colorScheme === "dark"
			? require("../assets/icon.png")
			: require("../assets/icon-dark.png");

	// The default background, not the plain one of sign-in and sign-up: a cold start signed out lands
	// here straight from the splash screen, whose color is the default background (app.config.ts)
	return (
		<Screen
			scroll={false}
			edges={["top", "bottom", "left", "right"]}
			contentContainerClassName="p-4"
		>
			<View className="flex flex-1 items-center justify-center gap-y-4 web:m-4">
				<View className="flex flex-row items-center gap-x-2">
					<Image source={appIcon} className="w-20 h-20 rounded-xl" />
					<View style={{ gap: 0 }}>
						{/* The weight by its class: a fontWeight on the default face would not pick Inter SemiBold */}
						<Text
							className="font-semibold"
							style={{ fontSize: 43.2, lineHeight: 40.2, marginBottom: -9 }}
						>
							Hero
						</Text>
						<Text
							className="font-semibold"
							style={{ fontSize: 43.2, lineHeight: 40.2 }}
						>
							App
						</Text>
					</View>
				</View>

				<Muted className="text-center">
					Ton carnet d’entraînement commence ici.
				</Muted>
			</View>
			<View className="flex flex-col gap-y-4 web:m-4">
				<Button
					onPress={() => {
						router.push("/sign-up");
					}}
				>
					<Button.Label>Créer un compte</Button.Label>
				</Button>
				<Button
					variant="secondary"
					onPress={() => {
						router.push("/sign-in");
					}}
				>
					<Button.Label>Se connecter</Button.Label>
				</Button>
			</View>
		</Screen>
	);
}
