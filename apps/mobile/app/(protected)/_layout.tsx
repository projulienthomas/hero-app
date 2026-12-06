import { Stack } from "expo-router";

import { ReminderSync } from "@/components/reminder-sync";
import { ResumeGuidedSession } from "@/components/resume-guided-session";

export const unstable_settings = {
	anchor: "(tabs)",
};

// Only mounted signed in: the root layout guards this group (Stack.Protected)
export default function ProtectedLayout() {
	return (
		<>
			<ResumeGuidedSession />
			<ReminderSync />
			{/* Every screen pushed here has a header with a back arrow only: a back title would be
			    wrong when the same screen is reached from several places. The header is opaque: on
			    iOS 26 a transparent one lets a scroll view lose its top inset after the keyboard. */}
			<Stack
				screenOptions={{
					headerShown: true,
					headerShadowVisible: true,
					headerTransparent: false,
					headerBackButtonDisplayMode: "minimal",
				}}
			>
				{/* The title is what the back button above it is read as (VoiceOver, long press menu):
				    without one, it is the route's name, "(tabs)" */}
				<Stack.Screen
					name="(tabs)"
					options={{ headerShown: false, title: "Retour" }}
				/>
				<Stack.Screen name="session/[id]" options={{ headerTitle: "Séance" }} />
				<Stack.Screen
					name="exercise/[id]"
					options={{ headerTitle: "Exercice" }}
				/>
				<Stack.Screen
					name="exercise-type/[id]"
					options={{ headerTitle: "Exercice" }}
				/>
				<Stack.Screen
					name="do-exercise"
					options={{ headerTitle: "Nouvel exercice" }}
				/>
				<Stack.Screen
					name="movement/[id]"
					options={{ headerTitle: "Exercice" }}
				/>
				<Stack.Screen name="slot/[id]" options={{ headerTitle: "Réglages" }} />
				<Stack.Screen
					name="guided-session"
					options={{ headerTitle: "Séance guidée" }}
				/>
				<Stack.Screen
					name="exercise-types"
					options={{ headerTitle: "Mes exercices type" }}
				/>
				<Stack.Screen name="stats" options={{ headerTitle: "Statistiques" }} />
				<Stack.Screen name="program" options={{ headerTitle: "Programme" }} />
				<Stack.Screen
					name="informations"
					options={{ headerTitle: "Modifier mon profil" }}
				/>
				<Stack.Screen name="timer" options={{ headerTitle: "Minuteur" }} />
				<Stack.Screen
					name="indicators"
					options={{ headerTitle: "Indicateurs" }}
				/>
				<Stack.Screen
					name="indicator/[id]"
					options={{ headerTitle: "Indicateur" }}
				/>
				<Stack.Screen name="days" options={{ headerTitle: "Jour par jour" }} />
				<Stack.Screen name="pathways" options={{ headerTitle: "Parcours" }} />
				<Stack.Screen
					name="pathway/[id]"
					options={{ headerTitle: "Parcours" }}
				/>
				<Stack.Screen name="stage/[id]" options={{ headerTitle: "Étape" }} />
				<Stack.Screen
					name="pathway-edit/[id]"
					options={{ headerTitle: "Parcours" }}
				/>
				<Stack.Screen
					name="stage-edit/[id]"
					options={{ headerTitle: "Étape" }}
				/>
				<Stack.Screen
					name="journal-charts"
					options={{ headerTitle: "Courbes" }}
				/>
				<Stack.Screen
					name="export"
					options={{ headerTitle: "Exporter mes données" }}
				/>
				<Stack.Screen
					name="import"
					options={{ headerTitle: "Importer un parcours" }}
				/>
				<Stack.Screen
					name="import-journal"
					options={{ headerTitle: "Importer un journal" }}
				/>
				<Stack.Screen name="reminders" options={{ headerTitle: "Rappels" }} />
				<Stack.Screen name="credits" options={{ headerTitle: "Crédits" }} />
				<Stack.Screen
					name="feedback"
					options={{
						presentation: "formSheet",
						headerShown: false,
						sheetAllowedDetents: [0.75, 1],
						sheetGrabberVisible: true,
					}}
				/>
				<Stack.Screen name="trophy" options={{ headerTitle: "Trophées" }} />
			</Stack>
		</>
	);
}
