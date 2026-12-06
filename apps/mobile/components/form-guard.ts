import { usePreventRemove } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

/**
 * Asks before a form with unsaved changes is left by the back button, the back swipe, Android's back
 * or a "Annuler" that goes back. While the form is dirty the screen is prevented from being removed:
 * the native stack blocks its swipe and the blocked removal waits until the user chooses. `leave`
 * lets the screen go at once, without the question: after a save, an archive or a deletion, nothing
 * is lost.
 */
export function useUnsavedChangesGuard(isDirty: boolean) {
	// Set for good once the screen is meant to go: the navigation may run on a later render
	const [isLeaving, setIsLeaving] = useState(false);

	const disablePrevention = usePreventRemove(
		isDirty && !isLeaving,
		({ repeat }) => {
			Alert.alert(
				"Abandonner les modifications ?",
				"Tes modifications ne sont pas enregistrées.",
				[
					{ text: "Continuer", style: "cancel" },
					{
						text: "Abandonner",
						style: "destructive",
						onPress: () => {
							setIsLeaving(true);
							repeat();
						},
					},
				],
			);
		},
	);

	const leave = (navigate: () => void) => {
		setIsLeaving(true);
		disablePrevention();
		navigate();
	};

	return { leave };
}
