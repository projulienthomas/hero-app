import { Redirect, Stack } from "expo-router";

import { ReminderSync } from "@/components/reminder-sync";
import { ResumeGuidedSession } from "@/components/resume-guided-session";
import { useAuth } from "@/context/supabase-provider";

export const unstable_settings = {
	initialRouteName: "(tabs)",
};

export default function ProtectedLayout() {
	const { session } = useAuth();

	if (!session) {
		return <Redirect href="/welcome" />;
	}

	return (
		<>
			<ResumeGuidedSession />
			<ReminderSync />
			<Stack
				screenOptions={{
					headerShown: false,
				}}
			>
				<Stack.Screen name="(tabs)" />
				<Stack.Screen name="modal" options={{ presentation: "modal" }} />
				<Stack.Screen
					name="session/[id]"
					options={({ route }) => {
						const params = route.params as { fromExercise?: string };
						return {
							presentation: "card",
							headerShown: true,
							headerTitle: "Session",
							headerBackTitle: params?.fromExercise === "true" ? "" : "List",
							headerBackVisible: params?.fromExercise !== "true",
							headerShadowVisible: true,
						};
					}}
				/>
				<Stack.Screen
					name="exercise/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Exercise",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="exercise-type/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Exercise Type",
						headerBackTitle: "Mes types",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="do-exercise"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "New Exercise",
						headerBackTitle: "Back",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="movement/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Exercice",
						headerBackTitle: "Retour",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="slot/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Réglages",
						headerBackTitle: "Programme",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="guided-session"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Séance guidée",
						headerBackTitle: "Séance",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="exercise-types"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Mes exercices type",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="stats"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Statistiques",
						headerBackTitle: "Back",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="indicators"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Indicateurs",
						headerBackTitle: "Journal",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="indicator/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Indicateur",
						headerBackTitle: "Retour",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="days"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Jour par jour",
						headerBackTitle: "Accueil",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="pathways"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Parcours",
						headerBackTitle: "Retour",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="pathway/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Parcours",
						headerBackTitle: "Retour",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="stage/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Étape",
						headerBackTitle: "Parcours",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="pathway-edit/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Parcours",
						headerBackTitle: "Retour",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="stage-edit/[id]"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Étape",
						headerBackTitle: "Retour",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="journal-charts"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Courbes",
						headerBackTitle: "Journal",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="export"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Exporter mes données",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="import"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Importer un parcours",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="import-journal"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Importer un journal",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="reminders"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Rappels",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="credits"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Crédits",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
				<Stack.Screen
					name="trophy"
					options={{
						presentation: "card",
						headerShown: true,
						headerTitle: "Trophées",
						headerBackTitle: "Settings",
						headerShadowVisible: true,
					}}
				/>
			</Stack>
		</>
	);
}
