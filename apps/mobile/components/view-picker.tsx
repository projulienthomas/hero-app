import { SegmentedControl } from "@expo/ui/community/segmented-control";
import { View } from "react-native";

import { SCREEN_CONTENT } from "@/components/screen";
import { useColorScheme } from "@/lib/useColorScheme";
import { cn } from "@/lib/utils";

// The native segmented control that switches a tab between its views (« Vue globale | Séances »,
// « Synthèse | Séances »), fixed above the scrolling part of the screen
export function ViewPicker<V extends string>(props: {
	views: readonly V[];
	labels: Record<V, string>;
	value: V;
	onChange: (value: V) => void;
}) {
	const { isDarkColorScheme } = useColorScheme();
	return (
		<View className="bg-background px-4 pb-2 pt-3">
			<View className={cn(SCREEN_CONTENT)}>
				<SegmentedControl
					values={props.views.map((view) => props.labels[view])}
					selectedIndex={props.views.indexOf(props.value)}
					onChange={(event) => {
						const view = props.views[event.nativeEvent.selectedSegmentIndex];
						if (view) props.onChange(view);
					}}
					// Follows the app's theme, which can differ from the system's
					appearance={isDarkColorScheme ? "dark" : "light"}
				/>
			</View>
		</View>
	);
}
