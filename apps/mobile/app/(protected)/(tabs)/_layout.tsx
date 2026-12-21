import * as Haptics from "expo-haptics";
import { NativeTabs } from "expo-router/native-tabs";
import React from "react";

import { tabLabelStyle, useThemeColors } from "@/lib/theme";

// The system tab bar (Liquid Glass on iOS 26, Material on Android): Aujourd’hui, Programme, Journal and
// Progrès. Réglages is a screen pushed from the gear of Aujourd’hui. Native tabs draw no header: each
// tab is a stack (its own _layout.tsx) that shows the title. Tapping the current tab again pops its
// stack, then scrolls its list to the top.
export default function TabsLayout() {
	const themeColors = useThemeColors();

	const handleTabPress = () => {
		Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
	};

	return (
		<NativeTabs
			tintColor={themeColors.foreground}
			labelStyle={tabLabelStyle}
			screenListeners={{
				tabPress: handleTabPress,
			}}
		>
			<NativeTabs.Trigger name="(home)">
				<NativeTabs.Trigger.Label>Aujourd’hui</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="sun.max" md="today" />
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="plan">
				<NativeTabs.Trigger.Label>Programme</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="map" md="map" />
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="journal">
				<NativeTabs.Trigger.Label>Journal</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="square.and.pencil" md="edit_note" />
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="progress">
				<NativeTabs.Trigger.Label>Progrès</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon
					sf="chart.line.uptrend.xyaxis"
					md="trending_up"
				/>
			</NativeTabs.Trigger>
		</NativeTabs>
	);
}
