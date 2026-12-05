import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

// A pill to pick one option among a few. `tone` accent marks a value entered (journal), the default
// tone a setting chosen.
export function Chip(props: {
	label: string;
	isSelected: boolean;
	onPress: () => void;
	tone?: "default" | "accent";
	accessibilityLabel?: string;
	className?: string;
}) {
	const accent = props.tone === "accent";
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityLabel={props.accessibilityLabel ?? props.label}
			accessibilityState={{ selected: props.isSelected }}
			className={cn(
				"px-3 py-2 rounded-lg border items-center justify-center",
				props.isSelected
					? accent
						? "bg-accent border-accent"
						: "bg-foreground border-foreground"
					: "border-border bg-default/30",
				props.className,
			)}
		>
			<Text
				className={
					props.isSelected
						? accent
							? "text-accent-foreground font-medium"
							: "text-background font-medium"
						: "text-foreground"
				}
			>
				{props.label}
			</Text>
		</Pressable>
	);
}
