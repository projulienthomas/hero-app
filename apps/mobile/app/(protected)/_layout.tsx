import { Stack } from "expo-router";

import { ReminderSync } from "@/components/reminder-sync";
import { ResumeGuidedSession } from "@/components/resume-guided-session";
import { TimerPill } from "@/components/timer-pill";
import { headerTitleStyle } from "@/lib/theme";

export const unstable_settings = {
	anchor: "(tabs)",
};

// One presentation rule: consulting is a push; creating or editing is a modal with « Annuler » and
// « Enregistrer » in its header and the unsaved changes guard (components/form-header.tsx,
// form-guard.ts); choosing is a sheet; destroying is an alert. The program stays a push: it is a
// workshop of days and exercises that opens its own modals. Route names follow it: `x/[id]` consults,
// `x-edit/[id]` creates or edits.
const EDIT_MODAL = { presentation: "modal" } as const;

// `logged-exercise/[id]?edit=1`: the edit form of a logged exercise
function isEditParam(params: object | undefined) {
	return (params as { edit?: string } | undefined)?.edit === "1";
}

// Only mounted signed in: the root layout guards this group (Stack.Protected)
export default function ProtectedLayout() {
	return (
		<>
			<ResumeGuidedSession />
			<ReminderSync />
			{/* Every screen pushed here has a header with a back arrow only: a back title would be
			    wrong when the same screen is reached from several places. A modal has no back arrow:
			    its form puts « Annuler » on the left. The header is opaque: on iOS 26 a transparent
			    one lets a scroll view lose its top inset after the keyboard. */}
			<Stack
				screenOptions={{
					headerShown: true,
					headerShadowVisible: false,
					headerTransparent: false,
					headerBackButtonDisplayMode: "minimal",
					headerTitleStyle,
				}}
			>
				{/* The title is what the back button above it is read as (VoiceOver, long press menu):
				    without one, it is the route's name, "(tabs)" */}
				<Stack.Screen
					name="(tabs)"
					options={{ headerShown: false, title: "Retour" }}
				/>
				<Stack.Screen name="settings" options={{ headerTitle: "Réglages" }} />
				<Stack.Screen name="journal" options={{ headerTitle: "Journal" }} />
				<Stack.Screen name="progress" options={{ headerTitle: "Progrès" }} />
				<Stack.Screen name="session/[id]" options={{ headerTitle: "Séance" }} />
				{/* A logged exercise is consulted (push); « Modifier » opens the same screen again with
				    `edit=1`, as a modal */}
				<Stack.Screen
					name="logged-exercise/[id]"
					options={({ route }) => ({
						headerTitle: "Exercice",
						presentation: isEditParam(route.params) ? "modal" : "card",
					})}
				/>
				<Stack.Screen
					name="movement-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Exercice" }}
				/>
				{/* Logged in the middle of a session: a swipe down never closes it, only « Annuler » */}
				<Stack.Screen
					name="logged-exercise/new"
					options={{
						...EDIT_MODAL,
						gestureEnabled: false,
						headerTitle: "Nouvel exercice",
					}}
				/>
				<Stack.Screen
					name="movement/[id]"
					options={{ headerTitle: "Exercice" }}
				/>
				<Stack.Screen
					name="slot-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Réglages" }}
				/>
				<Stack.Screen
					name="guided-session"
					options={{ headerTitle: "Séance guidée" }}
				/>
				<Stack.Screen
					name="quick-session"
					options={{ headerTitle: "Routine express" }}
				/>
				<Stack.Screen
					name="movements"
					options={{ headerTitle: "Mes exercices type" }}
				/>
				<Stack.Screen name="stats" options={{ headerTitle: "Statistiques" }} />
				<Stack.Screen name="program" options={{ headerTitle: "Programme" }} />
				<Stack.Screen
					name="profile"
					options={{ ...EDIT_MODAL, headerTitle: "Modifier mon profil" }}
				/>
				<Stack.Screen name="timer" options={{ headerTitle: "Minuteur" }} />
				<Stack.Screen
					name="indicators"
					options={{ headerTitle: "Indicateurs" }}
				/>
				<Stack.Screen
					name="indicator-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Indicateur" }}
				/>
				<Stack.Screen name="days" options={{ headerTitle: "Jour par jour" }} />
				<Stack.Screen
					name="plans"
					options={{ headerTitle: "Plan et objectifs" }}
				/>
				<Stack.Screen
					name="plan-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Plan" }}
				/>
				<Stack.Screen
					name="goal-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Objectif" }}
				/>
				<Stack.Screen name="places" options={{ headerTitle: "Mon matériel" }} />
				<Stack.Screen
					name="place-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Lieu" }}
				/>
				{/* « Où es-tu ? » before a session: choosing is a sheet */}
				<Stack.Screen
					name="session-place"
					options={{
						presentation: "formSheet",
						headerShown: false,
						sheetAllowedDetents: [0.6, 1],
						sheetGrabberVisible: true,
					}}
				/>
				<Stack.Screen name="pathways" options={{ headerTitle: "Parcours" }} />
				<Stack.Screen
					name="pathway/[id]"
					options={{ headerTitle: "Parcours" }}
				/>
				<Stack.Screen name="stage/[id]" options={{ headerTitle: "Étape" }} />
				<Stack.Screen
					name="pathway-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Parcours" }}
				/>
				<Stack.Screen
					name="stage-edit/[id]"
					options={{ ...EDIT_MODAL, headerTitle: "Étape" }}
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
					options={{ headerTitle: "Importer des données" }}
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
				<Stack.Screen name="trophies" options={{ headerTitle: "Trophées" }} />
			</Stack>
			<TimerPill />
		</>
	);
}
