import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/** One choice among a few, each on its own row, all readable at once */
export function RadioRows<T extends string>(props: {
	choices: readonly { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<View className="gap-2" accessibilityRole="radiogroup">
			{props.choices.map((choice) => {
				const isSelected = choice.value === props.value;
				return (
					<Pressable
						key={choice.value}
						onPress={() => props.onChange(choice.value)}
						accessibilityRole="radio"
						accessibilityState={{ checked: isSelected }}
						className={cn(
							"min-h-12 flex-row items-center gap-3 rounded-xl px-3 py-3 active:opacity-70",
							isSelected ? "bg-accent-soft" : "bg-default",
						)}
					>
						<View
							className={cn(
								"h-5 w-5 items-center justify-center rounded-full border-2",
								isSelected ? "border-accent" : "border-muted",
							)}
						>
							{isSelected && (
								<View className="h-2.5 w-2.5 rounded-full bg-accent" />
							)}
						</View>
						<Text className="flex-1 text-base">{choice.label}</Text>
					</Pressable>
				);
			})}
		</View>
	);
}
