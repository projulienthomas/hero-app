// « Personnaliser l’accueil »: the order and the hidden widgets of the home screen, kept on the device
// for each account (a phone can be shared). A preference only: nothing to clear on sign-out.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { DEFAULT_LAYOUT, isWidgetId, type HomeLayout } from "./registry";

const keyOf = (userId: string) => `home-layout:v1:${userId}`;

/** The saved layout; the default one when nothing was saved or it cannot be read */
export async function loadHomeLayout(userId: string): Promise<HomeLayout> {
	try {
		const raw = await AsyncStorage.getItem(keyOf(userId));
		if (!raw) return DEFAULT_LAYOUT;
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return DEFAULT_LAYOUT;
		const { order, hidden } = parsed as Record<string, unknown>;
		return {
			order: Array.isArray(order) ? order.filter(isWidgetId) : null,
			hidden: Array.isArray(hidden) ? hidden.filter(isWidgetId) : [],
		};
	} catch (error) {
		console.warn("Home layout:", error);
		return DEFAULT_LAYOUT;
	}
}

/** Saves the layout; null goes back to the default one */
export async function saveHomeLayout(
	userId: string,
	layout: HomeLayout | null,
) {
	if (layout === null) await AsyncStorage.removeItem(keyOf(userId));
	else await AsyncStorage.setItem(keyOf(userId), JSON.stringify(layout));
}
