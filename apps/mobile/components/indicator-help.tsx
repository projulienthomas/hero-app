import { Info } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { NoteText } from "@/components/note-text";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import { indicatorHelp, type Indicator } from "@/lib/journal/indicators";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The visible button stays small next to the name; its touch area reaches 44 pt (24 + 2 × 10)
const SIZE = 24;
const HIT_SLOP = 10;

// The discreet « i » next to an indicator's name: it opens the help the user wrote for it (ADR-0003),
// shown as written. Nothing when the indicator has no help.
export function IndicatorHelp(props: {
	indicator: Pick<Indicator, "name" | "help">;
	className?: string;
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const help = indicatorHelp(props.indicator);
	if (help === null) return null;

	return (
		<>
			<Pressable
				onPress={() => setIsOpen(true)}
				hitSlop={HIT_SLOP}
				accessibilityRole="button"
				accessibilityLabel={`Aide sur ${props.indicator.name}`}
				style={{ width: SIZE, height: SIZE }}
				className={cn(
					"items-center justify-center rounded-full active:opacity-60",
					props.className,
				)}
			>
				<Info size={18} color={colors.mutedForeground} />
			</Pressable>
			<Sheet
				isOpen={isOpen}
				onClose={() => setIsOpen(false)}
				title={props.indicator.name}
			>
				<NoteText text={help} />
			</Sheet>
		</>
	);
}

// An indicator's name with its « i » right after it, in a row that takes the room left (flex-1): the
// name wraps before the button is pushed out. suffix follows the name (its unit).
export function IndicatorName(props: {
	indicator: Pick<Indicator, "name" | "help">;
	className?: string;
	suffix?: string;
}) {
	return (
		<View className="flex-1 flex-row items-center gap-1">
			<Text className={cn("shrink", props.className)}>
				{props.indicator.name}
				{props.suffix}
			</Text>
			<IndicatorHelp indicator={props.indicator} />
		</View>
	);
}
