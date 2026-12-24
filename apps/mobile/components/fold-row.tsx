import {
	ChevronDown,
	ChevronRight,
	ChevronUp,
	type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";

import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type RowProps = {
	title: string;
	/** One line under the title: what is inside, without opening it */
	summary?: string | null;
	icon?: LucideIcon;
	/** The first row of its card has no line above it */
	isFirst?: boolean;
};

function RowText(props: RowProps) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<>
			{Icon && <Icon size={22} color={colors.foreground} />}
			<View className="flex-1 gap-0.5">
				<Text className="text-base font-medium">{props.title}</Text>
				{props.summary ? (
					<Text className="text-sm text-muted">{props.summary}</Text>
				) : null}
			</View>
		</>
	);
}

const ROW = "min-h-14 flex-row items-center gap-3 py-3 active:opacity-70";

/** A row of a card (« px-4 ») that opens a screen */
export function LinkRow(props: RowProps & { onPress: () => void }) {
	const colors = useThemeColors();
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={cn(ROW, !props.isFirst && "border-t border-border")}
		>
			<RowText {...props} />
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}

/**
 * A row of a card (« px-4 ») that unfolds its content in place: what can wait is asked for. `isOpen`
 * and `onToggle` when the screen decides (a form that opens on a problem); it keeps its own state
 * otherwise.
 */
export function Fold(
	props: RowProps & {
		children: ViewProps["children"];
		isOpen?: boolean;
		onToggle?: (isOpen: boolean) => void;
	},
) {
	const colors = useThemeColors();
	const [ownOpen, setOwnOpen] = useState(false);
	const isOpen = props.isOpen ?? ownOpen;
	const Chevron = isOpen ? ChevronUp : ChevronDown;

	const toggle = () => {
		setOwnOpen(!isOpen);
		props.onToggle?.(!isOpen);
	};

	return (
		<View className={cn(!props.isFirst && "border-t border-border")}>
			<Pressable
				onPress={toggle}
				accessibilityRole="button"
				accessibilityState={{ expanded: isOpen }}
				className={ROW}
			>
				<RowText {...props} />
				<Chevron size={18} color={colors.mutedForeground} />
			</Pressable>
			{isOpen && <View className="pb-4">{props.children}</View>}
		</View>
	);
}
