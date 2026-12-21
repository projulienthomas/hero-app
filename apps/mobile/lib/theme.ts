import { Platform } from "react-native";
import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { useCSSVariable } from "uniwind";

import { useColorScheme } from "@/lib/useColorScheme";

const TOKENS = {
	background: "--color-background",
	backgroundPlain: "--color-background-plain",
	foreground: "--color-foreground",
	border: "--color-border",
	mutedForeground: "--color-muted",
	popover: "--color-overlay",
	primary: "--color-foreground",
	primaryForeground: "--color-background",
	input: "--color-field",
	/** The accent to draw or write with: icons, lines, links */
	brand: "--color-accent-text",
	/** The accent to fill with, under accentForeground */
	accent: "--color-accent",
	accentForeground: "--color-accent-foreground",
	/** The danger color to draw or write with */
	destructive: "--color-danger-text",
	/** The danger color to fill with, under dangerForeground */
	danger: "--color-danger",
	dangerForeground: "--color-danger-foreground",
	success: "--color-success",
	warning: "--color-warning",
	successText: "--color-success-text",
	warningText: "--color-warning-text",
	chart1: "--color-chart-1",
	chart2: "--color-chart-2",
	chart3: "--color-chart-3",
	chart4: "--color-chart-4",
	chart5: "--color-chart-5",
} as const;

export type ThemeColors = Record<keyof typeof TOKENS, string>;

const names = Object.values(TOKENS);

/**
 * Theme tokens (from global.css) as plain color strings, for the places that
 * can't take a className: icon colors, navigation options, chart styles.
 */
export function useThemeColors(): ThemeColors {
	const values = useCSSVariable(names) as (string | number | undefined)[];
	const keys = Object.keys(TOKENS) as (keyof typeof TOKENS)[];
	return Object.fromEntries(
		keys.map((key, index) => [key, String(values[index] ?? "")]),
	) as ThemeColors;
}

// Inter's faces by PostScript name (embedded by expo-font, see the --font-* variables of global.css),
// for the places a className doesn't reach: navigation headers and bars
const FONTS: Theme["fonts"] = {
	regular: { fontFamily: "Inter-Regular", fontWeight: "400" },
	medium: { fontFamily: "Inter-Medium", fontWeight: "500" },
	bold: { fontFamily: "Inter-SemiBold", fontWeight: "600" },
	heavy: { fontFamily: "Inter-Bold", fontWeight: "700" },
};

/**
 * A native header's title in Inter. With Liquid Glass (iOS 26) the header ignores the navigation
 * theme's fonts and only takes an explicit headerTitleStyle: a stack passes this one.
 */
export const headerTitleStyle = FONTS.bold;

/** The tab bar's labels in Inter, at the system's medium weight. */
export const tabLabelStyle = FONTS.medium;

export function useNavigationTheme(): Theme {
	const { isDarkColorScheme } = useColorScheme();
	const palette = useThemeColors();
	const base = isDarkColorScheme ? DarkTheme : DefaultTheme;
	return {
		...base,
		fonts: FONTS,
		colors: {
			...base.colors,
			primary: palette.foreground,
			background: palette.background,
			card: palette.background,
			text: palette.foreground,
			border: palette.border,
			notification: palette.danger,
		},
	};
}

/**
 * Background for an @expo/ui BottomSheet. iOS draws its own sheet material (glass), so the content
 * stays transparent on top of it; Android's sheet takes the overlay color.
 */
export function sheetBackgroundStyle(colors: ThemeColors) {
	return Platform.OS === "ios"
		? undefined
		: { backgroundColor: colors.popover };
}
