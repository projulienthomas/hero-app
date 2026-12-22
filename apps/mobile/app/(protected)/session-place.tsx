import { Redirect } from "expo-router";

// « Où es-tu ? » is gone: the place is on the session's own screen (components/session-preview.tsx).
// The route stays while app/(protected)/_layout.tsx declares it.
export default function SessionPlaceSheet() {
	return <Redirect href="/(protected)/(tabs)/(home)" />;
}
