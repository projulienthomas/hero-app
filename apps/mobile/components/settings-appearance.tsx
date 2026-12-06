import { SegmentedControl } from "@expo/ui/community/segmented-control";
import { SunMoon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import {
	type ColorSchemePreference,
	getColorSchemePreference,
	setColorSchemePreference,
} from "@/lib/color-scheme-preference";
import { useThemeColors } from "@/lib/theme";
import { useColorScheme } from "@/lib/useColorScheme";

const OPTIONS: { value: ColorSchemePreference; label: string }[] = [
	{ value: "light", label: "Clair" },
	{ value: "dark", label: "Sombre" },
	{ value: "system", label: "Auto" },
];

// The light / dark / auto choice, as a row of the settings list
export function SettingsAppearance() {
	const colors = useThemeColors();
	const { isDarkColorScheme } = useColorScheme();
	const [preference, setPreference] = useState<ColorSchemePreference>("system");

	const choose = (index: number) => {
		const option = OPTIONS[index];
		if (!option) return;
		setPreference(option.value);
		setColorSchemePreference(option.value);
	};

	useEffect(() => {
		getColorSchemePreference().then(setPreference);
	}, []);

	return (
		<View className="gap-3 p-4">
			<View className="flex-row items-center gap-3">
				<SunMoon size={20} color={colors.mutedForeground} />
				<Text className="flex-1 text-base font-medium">Apparence</Text>
			</View>
			<SegmentedControl
				values={OPTIONS.map((option) => option.label)}
				selectedIndex={OPTIONS.findIndex(
					(option) => option.value === preference,
				)}
				onChange={(event) => choose(event.nativeEvent.selectedSegmentIndex)}
				// Follows the app's theme, which can differ from the system's
				appearance={isDarkColorScheme ? "dark" : "light"}
			/>
		</View>
	);
}
