import { ChevronDown, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";

import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** One row of a card that opens a screen or a sheet: a title, what it holds, an arrow */
export function LinkRow(props: {
	title: string;
	detail?: string;
	isFirst?: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={cn(
				"min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			<RowText title={props.title} detail={props.detail} />
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}

/** One row of a card that unfolds what is under it: closed until asked for */
export function FoldRow(props: {
	title: string;
	detail?: string;
	isFirst?: boolean;
	children: ViewProps["children"];
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const Icon = isOpen ? ChevronDown : ChevronRight;
	return (
		<View className={cn(!props.isFirst && "border-t border-border")}>
			<Pressable
				onPress={() => setIsOpen(!isOpen)}
				accessibilityRole="button"
				accessibilityState={{ expanded: isOpen }}
				className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-70"
			>
				<RowText title={props.title} detail={props.detail} />
				<Icon size={18} color={colors.mutedForeground} />
			</Pressable>
			{isOpen && <View className="px-4 pb-4">{props.children}</View>}
		</View>
	);
}

function RowText(props: { title: string; detail?: string }) {
	return (
		<View className="flex-1 gap-0.5">
			<Text className="text-base font-medium">{props.title}</Text>
			{props.detail ? (
				<Text className="text-sm text-muted">{props.detail}</Text>
			) : null}
		</View>
	);
}
