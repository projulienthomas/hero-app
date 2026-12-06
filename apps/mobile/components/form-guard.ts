import { useNavigation, useRoute } from "expo-router";
import { usePreventRemoveContext } from "expo-router/react-navigation";
import { useEffect, useId, useRef } from "react";
import { Alert } from "react-native";

/**
 * Asks before a form with unsaved changes is left by the back button, the back swipe, Android's back
 * or a "Annuler" that goes back. Like usePreventRemove: the screen is marked as prevented so the
 * native stack blocks its swipe (preventNativeDismiss) and sends the removal through `beforeRemove`,
 * where it is held until the user chooses. Unlike usePreventRemove, `leave` lets the screen go at
 * once, without the question: after a save, an archive or a deletion, nothing is lost.
 */
export function useUnsavedChangesGuard(isDirty: boolean) {
	const navigation = useNavigation();
	const route = useRoute();
	const preventRemove = usePreventRemoveContext();
	const id = useId();
	// Set for good once the screen is meant to go: the navigation may run on a later render
	const isLeaving = useRef(false);

	const leave = (navigate: () => void) => {
		isLeaving.current = true;
		navigate();
	};

	useEffect(() => {
		preventRemove.setPreventRemove(id, route.key, isDirty);
		return () => preventRemove.setPreventRemove(id, route.key, false);
	}, [isDirty, route.key]);

	useEffect(
		() =>
			navigation.addListener("beforeRemove", (event) => {
				if (!isDirty || isLeaving.current) return;
				event.preventDefault();
				Alert.alert(
					"Abandonner les modifications ?",
					"Tes modifications ne sont pas enregistrées.",
					[
						{ text: "Continuer", style: "cancel" },
						{
							text: "Abandonner",
							style: "destructive",
							onPress: () => {
								isLeaving.current = true;
								navigation.dispatch(event.data.action);
							},
						},
					],
				);
			}),
		[navigation, isDirty],
	);

	return { leave };
}
