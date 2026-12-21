import {
	ChevronRight,
	LineChart,
	SlidersHorizontal,
	type LucideIcon,
} from "lucide-react-native";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** A row that leads somewhere: a title, what it holds, a chevron */
export function JournalLinkRow(props: {
	icon?: LucideIcon;
	label: string;
	detail?: string;
	isFirst: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={cn(
				"min-h-14 flex-row items-center gap-3 py-3 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			{Icon && <Icon size={22} color={colors.foreground} />}
			<View className="flex-1 gap-0.5">
				<Text className="text-base text-foreground">{props.label}</Text>
				{props.detail && (
					<Text className="text-sm text-muted">{props.detail}</Text>
				)}
			</View>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

/** Where the journal leads: its curves, and the choice of what is noted */
export function JournalLinks() {
	const router = useRouter();
	return (
		<View className="rounded-card bg-surface px-4">
			<JournalLinkRow
				icon={LineChart}
				label="Voir les courbes"
				isFirst
				onPress={() => router.push("/journal-charts")}
			/>
			<JournalLinkRow
				icon={SlidersHorizontal}
				label="Choisir ce que je note"
				isFirst={false}
				onPress={() => router.push("/indicators")}
			/>
		</View>
	);
}
