import * as Haptics from "expo-haptics";
import { NativeTabs } from "expo-router/native-tabs";
import React from "react";

import { useThemeColors } from "@/lib/theme";

// The system tab bar (Liquid Glass on iOS 26, Material on Android). Native tabs draw no header: each
// tab is a stack (its own _layout.tsx) that shows the title. Tapping the current tab again pops its
// stack, then scrolls its list to the top.
export default function TabsLayout() {
	const themeColors = useThemeColors();

	const handleTabPress = () => {
		Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
	};

	return (
		<NativeTabs
			tintColor={themeColors.brand}
			screenListeners={{
				tabPress: handleTabPress,
			}}
		>
			<NativeTabs.Trigger name="(home)">
				<NativeTabs.Trigger.Label>Accueil</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="house" md="home" />
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="sessions">
				<NativeTabs.Trigger.Label>Séances</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="list.bullet" md="list" />
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="journal">
				<NativeTabs.Trigger.Label>Journal</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="square.and.pencil" md="edit_note" />
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="settings">
				<NativeTabs.Trigger.Label>Réglages</NativeTabs.Trigger.Label>
				<NativeTabs.Trigger.Icon sf="gearshape" md="settings" />
			</NativeTabs.Trigger>
		</NativeTabs>
	);
}
