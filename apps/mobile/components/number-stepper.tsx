import { Input } from "heroui-native";
import { MinusIcon, PlusIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { formatNumber } from "@/lib/journal/values";
import { parseSetNumber } from "@/lib/logged-sets";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// A number changed with one thumb: − and + on each side of its field, which still opens the keyboard.
// The value is the text of the field, as typed (« 12,5 »).
export function NumberStepper(props: {
	label: string;
	/** Read out for the field and its two buttons: « Charge en kilos » */
	accessibilityLabel: string;
	value: string;
	onChange: (value: string) => void;
	step: number;
	maxLength: number;
	isDecimal?: boolean;
	isInvalid?: boolean;
	/** Alone on its line rather than sharing one */
	isWide?: boolean;
	placeholder?: string;
}) {
	const colors = useThemeColors();
	const move = (direction: 1 | -1) => {
		const current = parseSetNumber(props.value.trim() || "0");
		if (Number.isNaN(current)) return;
		const next = Math.max(0, current + direction * props.step);
		props.onChange(formatNumber(Math.round(next * 100) / 100));
	};
	const button = (direction: 1 | -1) => {
		const Icon = direction === 1 ? PlusIcon : MinusIcon;
		return (
			<Pressable
				onPress={() => move(direction)}
				accessibilityRole="button"
				accessibilityLabel={`${direction === 1 ? "Augmenter" : "Diminuer"} : ${props.accessibilityLabel}`}
				className="h-12 w-11 items-center justify-center active:opacity-60"
			>
				<Icon size={20} color={colors.foreground} />
			</Pressable>
		);
	};
	return (
		<View className={cn("gap-1", !props.isWide && "flex-1")}>
			<Text className="px-1 text-sm text-muted">{props.label}</Text>
			<View className="flex-row items-center rounded-2xl bg-default">
				{button(-1)}
				<Input
					variant="secondary"
					value={props.value}
					onChangeText={props.onChange}
					isInvalid={props.isInvalid}
					maxLength={props.maxLength}
					keyboardType={props.isDecimal ? "decimal-pad" : "number-pad"}
					placeholder={props.placeholder ?? "0"}
					accessibilityLabel={props.accessibilityLabel}
					selectTextOnFocus
					className="h-auto min-h-12 flex-1 rounded-none border-0 bg-transparent px-0 shadow-none text-center text-xl font-semibold"
				/>
				{button(1)}
			</View>
		</View>
	);
}
