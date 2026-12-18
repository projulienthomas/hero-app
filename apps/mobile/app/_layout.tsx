import "react-native-reanimated";
import "../global.css";

import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider } from "heroui-native";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { AuthProvider, useAuth } from "@/context/supabase-provider";
import { useApplyColorSchemePreference } from "@/lib/color-scheme-preference";
import { queryClient } from "@/lib/queries/client";
import { persistOptions } from "@/lib/queries/persist";
import {
	headerTitleStyle,
	useNavigationTheme,
	useThemeColors,
} from "@/lib/theme";
import { startLiveActivities } from "@/lib/timer/live-activity";

// Sign-in and sign-up open as modals over the welcome screen
const authModalOptions = {
	presentation: "modal",
	headerShown: true,
	headerShadowVisible: false,
	gestureEnabled: true,
	headerTitleStyle,
} as const;

export default function AppLayout() {
	const navigationTheme = useNavigationTheme();
	const preferenceApplied = useApplyColorSchemePreference();

	// Live Activities left by a previous run: redrawn, or ended when their countdown is over
	useEffect(() => {
		startLiveActivities();
	}, []);

	// The splash screen stays up until AuthProvider hides it, so rendering
	// nothing here avoids a frame in the wrong color scheme.
	if (!preferenceApplied) {
		return null;
	}

	return (
		<GestureHandlerRootView style={{ flex: 1 }}>
			<ThemeProvider value={navigationTheme}>
				<StatusBar style="auto" />
				<HeroUINativeProvider
					config={{ devInfo: { stylingPrinciples: false } }}
				>
					<PersistQueryClientProvider
						client={queryClient}
						persistOptions={persistOptions}
					>
						<AuthProvider>
							<View className="flex-1 bg-background">
								<RootStack />
								<AuthLoadingOverlay />
							</View>
						</AuthProvider>
					</PersistQueryClientProvider>
				</HeroUINativeProvider>
			</ThemeProvider>
		</GestureHandlerRootView>
	);
}

// The only access rule of the app: signed in, the protected group; signed out, welcome and the
// auth modals. Rendering nothing until the initial session is known keeps the splash screen up, so
// a cold start (or a deep link) lands on the right screen without passing through the other one.
function RootStack() {
	const { isReady, session } = useAuth();
	const colors = useThemeColors();
	// The header of the auth modals on the plain background of their screen (components/screen.tsx)
	const headerStyle = { backgroundColor: colors.backgroundPlain };

	if (!isReady) {
		return null;
	}

	return (
		<Stack
			screenOptions={{
				headerShown: false,
				gestureEnabled: false,
				// Opaque like the protected stack's (the auth modals, the not-found screen)
				headerTransparent: false,
			}}
		>
			{/* The title of a group or of welcome is what the back button of the not-found screen
			    above it is read as (VoiceOver, long press menu): without one, "(protected)" */}
			<Stack.Protected guard={!!session}>
				<Stack.Screen name="(protected)" options={{ title: "Retour" }} />
			</Stack.Protected>
			<Stack.Protected guard={!session}>
				<Stack.Screen name="welcome" options={{ title: "Retour" }} />
				<Stack.Screen
					name="sign-up"
					options={{
						...authModalOptions,
						headerStyle,
						headerTitle: "Inscription",
					}}
				/>
				<Stack.Screen
					name="sign-in"
					options={{
						...authModalOptions,
						headerStyle,
						headerTitle: "Connexion",
					}}
				/>
			</Stack.Protected>
			{/* OAuth callback (hero-app://auth): reached signed in or signed out */}
			<Stack.Screen name="auth" />
		</Stack>
	);
}

function AuthLoadingOverlay() {
	const { isLoading } = useAuth();

	if (!isLoading) {
		return null;
	}

	return (
		<View className="absolute inset-0 items-center justify-center bg-background/80">
			<ActivityIndicator size="large" />
		</View>
	);
}
