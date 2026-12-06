// auth.tsx

import { useRouter } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";

import { SafeAreaView } from "@/components/safe-area-view";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";

export default function AuthCallback() {
	const router = useRouter();
	const { session } = useAuth();

	useEffect(() => {
		// If we have a session, redirect to main app
		if (session) {
			router.replace("/(protected)/(tabs)/(home)");
			return;
		}

		// If no session after a short delay, redirect to welcome
		const timeout = setTimeout(() => {
			router.replace("/welcome");
		}, 3000);

		return () => clearTimeout(timeout);
	}, [session, router]);

	return (
		<SafeAreaView className="flex-1 bg-background">
			<View className="flex-1 items-center justify-center gap-4">
				<ActivityIndicator size="large" />
				<Text className="text-center text-muted">Connexion en cours…</Text>
			</View>
		</SafeAreaView>
	);
}
