import { ChevronDown, ChevronUp } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";

import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/lib/theme";

// A card closed on its title and one line, opened by a tap: what a screen keeps for who asks for it
export function Disclosure(props: {
	title: string;
	/** What the closed card already says of its content */
	subtitle?: string | null;
	/** Open from the first render, when its content needs the user */
	isInitiallyOpen?: boolean;
	children: ViewProps["children"];
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(props.isInitiallyOpen ?? false);
	const Chevron = isOpen ? ChevronUp : ChevronDown;
	return (
		<View className="rounded-card bg-surface px-4">
			<Pressable
				onPress={() => setIsOpen((value) => !value)}
				accessibilityRole="button"
				accessibilityLabel={[props.title, props.subtitle]
					.filter(Boolean)
					.join(", ")}
				accessibilityState={{ expanded: isOpen }}
				className="min-h-14 flex-row items-center gap-3 py-3 active:opacity-70"
			>
				<View className="flex-1 gap-0.5">
					<Text className="text-base font-medium">{props.title}</Text>
					{props.subtitle ? (
						<Text className="text-sm text-muted" numberOfLines={2}>
							{props.subtitle}
						</Text>
					) : null}
				</View>
				<Chevron size={18} color={colors.mutedForeground} />
			</Pressable>
			{isOpen && (
				<View className="border-t border-border">{props.children}</View>
			)}
		</View>
	);
}
