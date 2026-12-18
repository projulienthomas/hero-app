import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

// Where a joined cell sits in its row: its outer edge is rounded and carries the left border
export type ChipEdge = "start" | "middle" | "end" | "only";

// A pill to pick one option among a few. `tone` accent marks a value entered (journal), the default
// tone a setting chosen. `shape` pill (default) has its natural width; cell is a 44 pt case that
// fills its share of a row (equal widths); joined is a cell glued to its neighbours, `edge` telling
// which end of the row it is (the scale of the journal).
export function Chip(props: {
	label: string;
	isSelected: boolean;
	onPress: () => void;
	tone?: "default" | "accent";
	shape?: "pill" | "cell" | "joined";
	edge?: ChipEdge;
	accessibilityLabel?: string;
	className?: string;
}) {
	const accent = props.tone === "accent";
	const shape = props.shape ?? "pill";
	const edge = props.edge ?? "middle";
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityLabel={props.accessibilityLabel ?? props.label}
			accessibilityState={{ selected: props.isSelected }}
			className={cn(
				"items-center justify-center",
				shape === "pill" && "px-3 py-2 rounded-lg border",
				shape === "cell" && "min-h-11 flex-1 px-2 py-2 rounded-lg border",
				shape === "joined" && [
					"h-11 flex-1 px-0 border-y border-r",
					(edge === "start" || edge === "only") && "border-l rounded-l-lg",
					(edge === "end" || edge === "only") && "rounded-r-lg",
				],
				props.isSelected
					? accent
						? "bg-accent border-accent"
						: "bg-foreground border-foreground"
					: "border-muted/50 bg-surface",
				props.className,
			)}
		>
			{/* A joined cell is narrow: its label shrinks to fit rather than being cut (« 10 » at large
			text sizes, Inter being wider than the system font) */}
			<Text
				numberOfLines={shape === "joined" ? 1 : undefined}
				adjustsFontSizeToFit={shape === "joined"}
				minimumFontScale={0.7}
				className={cn(
					shape === "cell" && "text-center",
					props.isSelected
						? accent
							? "text-accent-foreground font-medium"
							: "text-background font-medium"
						: "text-foreground",
				)}
			>
				{props.label}
			</Text>
		</Pressable>
	);
}
