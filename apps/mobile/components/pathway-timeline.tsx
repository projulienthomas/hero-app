import { View } from "react-native";

import type { TimelineSegment } from "@/lib/pathway/position";
import { cn } from "@/lib/utils";

/**
 * Where the user is among the stages, one segment each: the same bar as at the top of « Aujourd’hui »
 * (components/dashboard/header.tsx), so that it reads the same from one tab to the other.
 */
export function PathwayTimeline(props: { segments: TimelineSegment[] }) {
	return (
		<View className="flex-row gap-1.5">
			{props.segments.map((segment) => (
				<View
					key={segment.stageId}
					className={cn(
						"h-1 flex-1 rounded-full",
						segment.state === "current"
							? "bg-accent"
							: segment.state === "upcoming"
								? "bg-muted/30"
								: "bg-accent/45",
					)}
				/>
			))}
		</View>
	);
}

/** The stages as dots, for a parallel pathway: filled once passed, ringed while current */
export function StageDots(props: { segments: TimelineSegment[] }) {
	return (
		<View className="flex-row flex-wrap items-center gap-1.5">
			{props.segments.map((segment) => (
				<View
					key={segment.stageId}
					className={cn(
						"h-2.5 w-2.5 rounded-full",
						segment.state === "past" && "bg-accent",
						segment.state === "current" &&
							"border-2 border-accent bg-accent-soft",
						segment.state === "upcoming" && "border border-border",
						segment.state === "skipped" && "bg-default",
					)}
				/>
			))}
		</View>
	);
}
