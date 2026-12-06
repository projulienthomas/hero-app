import { Text } from "react-native";

import { cn } from "@/lib/utils";

// The chart tokens, light and dark from global.css
const PALETTE = [
	"bg-chart-1/15 text-chart-1 border border-chart-1/30",
	"bg-chart-2/15 text-chart-2 border border-chart-2/30",
	"bg-chart-3/15 text-chart-3 border border-chart-3/30",
	"bg-chart-4/15 text-chart-4 border border-chart-4/30",
	"bg-chart-5/15 text-chart-5 border border-chart-5/30",
];
const NEUTRAL = "bg-default text-default-foreground border border-border";

// Same label, same color: day names are free text, so the color comes from the name
function colorFor(label: string) {
	let hash = 0;
	for (const char of label) hash = (hash * 31 + char.charCodeAt(0)) | 0;
	return PALETTE[Math.abs(hash) % PALETTE.length];
}

/** Badge of a session's day name; a free session (no day) is neutral */
export function TypeSessionBadge(props: { label: string | null }) {
	return (
		<Text
			className={cn(
				"mr-3 px-2 py-1 rounded-md font-medium text-xs",
				props.label ? colorFor(props.label) : NEUTRAL,
			)}
		>
			{props.label ?? "Libre"}
		</Text>
	);
}
