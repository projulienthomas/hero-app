import { View } from "react-native";

import { Text } from "@/components/ui/text";
import type { TimelineSegment } from "@/lib/pathway/position";
import { cn } from "@/lib/utils";

// Length a stage takes on the bar: real days once visited, the indicative length otherwise
function weightOf(segment: TimelineSegment, fallback: number): number {
	if (segment.state === "current") {
		const days = segment.days ?? 1;
		// The stage goes on: its bar reaches its indicative length, or a little beyond today
		return Math.max(days, segment.expectedDays ?? Math.ceil(days * 1.3));
	}
	if (segment.state === "past") return Math.max(1, segment.days ?? 1);
	if (segment.state === "skipped") return fallback / 3;
	return segment.expectedDays ?? fallback;
}

// A pathway as one horizontal bar: each stage a segment as long as its real days (past, current) or
// its indicative length (upcoming, outlined), with a mark for today in the current stage. Plain
// Views, no chart dependency. `compact` for the home screen; otherwise the stages' numbers run below.
export function PathwayTimeline(props: {
	segments: TimelineSegment[];
	compact?: boolean;
}) {
	const known = props.segments
		.map((segment) => segment.expectedDays ?? segment.days)
		.filter((value): value is number => value !== null && value > 0);
	const fallback =
		known.length > 0
			? known.reduce((sum, value) => sum + value, 0) / known.length
			: 14;
	const weights = props.segments.map((segment) => weightOf(segment, fallback));
	const total = weights.reduce((sum, value) => sum + value, 0) || 1;
	// Every stage stays visible, even a short one in a long pathway
	const minimum = total * (props.compact ? 0.06 : 0.08);
	const height = props.compact ? "h-2" : "h-3.5";

	return (
		<View className="gap-1.5">
			<View className="flex-row gap-1">
				{props.segments.map((segment, index) => {
					const flex = Math.max(weights[index], minimum);
					if (segment.state === "current") {
						const share = Math.min(
							1,
							(segment.days ?? 1) / Math.max(1, weights[index]),
						);
						return (
							<View
								key={segment.stageId}
								style={{ flex }}
								className={cn(
									height,
									"flex-row overflow-hidden rounded-full bg-accent-soft",
								)}
							>
								<View
									style={{ width: `${share * 100}%` }}
									className="h-full rounded-full bg-accent"
								/>
								{/* Today */}
								<View className="-ml-1 h-full w-1 rounded-full bg-foreground" />
							</View>
						);
					}
					return (
						<View
							key={segment.stageId}
							style={{ flex }}
							className={cn(
								height,
								"rounded-full",
								segment.state === "past" && "bg-accent",
								segment.state === "upcoming" && "border border-border",
								segment.state === "skipped" && "bg-default",
							)}
						/>
					);
				})}
			</View>
			{!props.compact && (
				<View className="flex-row gap-1">
					{props.segments.map((segment, index) => (
						<Text
							key={segment.stageId}
							style={{ flex: Math.max(weights[index], minimum) }}
							className={cn(
								"text-center text-[11px]",
								segment.state === "current"
									? "font-semibold text-foreground"
									: "text-muted",
							)}
							numberOfLines={1}
						>
							{index + 1}
						</Text>
					))}
				</View>
			)}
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
