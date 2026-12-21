import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

// Where a joined cell sits in its row: its outer edge is rounded and carries the left border
export type ChipEdge = "start" | "middle" | "end" | "only";

// A choice among a few: a neutral block, tinted once picked. `tone` accent marks a value entered
// (journal) with the full accent, the default tone a setting chosen with a soft tint, so that a form
// full of settings does not compete with its button. `shape` pill (default) has its natural width;
// cell is a 44 pt case that fills its share of a row (equal widths); joined is a cell glued to its
// neighbours, `edge` telling which end of the row it is (the scale of the journal).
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
			hitSlop={shape === "pill" ? 2 : undefined}
			accessibilityRole="button"
			accessibilityLabel={props.accessibilityLabel ?? props.label}
			accessibilityState={{ selected: props.isSelected }}
			className={cn(
				"items-center justify-center active:opacity-70",
				shape === "pill" && "min-h-10 rounded-xl border px-3.5 py-2",
				shape === "cell" && "min-h-11 flex-1 rounded-xl border px-2 py-2",
				// The card shows between two cells: no outline to draw
				shape === "joined" && [
					"h-11 flex-1 border-r border-surface px-0",
					(edge === "start" || edge === "only") && "rounded-l-xl",
					(edge === "end" || edge === "only") && "rounded-r-xl border-r-0",
				],
				props.isSelected
					? accent
						? cn("bg-accent", shape !== "joined" && "border-accent")
						: cn("bg-accent-soft", shape !== "joined" && "border-accent-text")
					: cn("bg-default", shape !== "joined" && "border-default"),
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
							? "font-semibold text-accent-foreground"
							: "font-semibold text-accent"
						: "text-foreground",
				)}
			>
				{props.label}
			</Text>
		</Pressable>
	);
}
