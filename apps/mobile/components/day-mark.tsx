import { View } from "react-native";

import { ProgressRing } from "@/components/progress-ring";
import { Text } from "@/components/ui/text";
import type { DayStatus } from "@/lib/pathway/streaks";
import { cn } from "@/lib/utils";

// One day at a glance, for the strip of the home screen and the month grid: the day's number in a
// ring that fills with the share of the journal noted, and a dot under it for a done session (with
// their count when there are several). A thin accent outline marks the day of a pathway's transition.
// An empty day is only empty: never marked as missed.
export function DayMark(props: {
	label: string;
	status: DayStatus | undefined;
	size: number;
	isToday?: boolean;
	isSelected?: boolean;
	isFuture?: boolean;
	/** A pathway changed stage that day */
	isMarked?: boolean;
}) {
	const status = props.status;
	const journal =
		status && status.journalTotal > 0
			? status.journalFilled / status.journalTotal
			: 0;
	const sessions = status?.sessionsDone ?? 0;

	return (
		<View className={cn("items-center gap-1", props.isFuture && "opacity-30")}>
			<View
				className={cn(
					"rounded-full border p-px",
					props.isMarked ? "border-accent" : "border-transparent",
					props.isSelected && "bg-default",
				)}
			>
				<ProgressRing
					value={journal}
					size={props.size}
					strokeWidth={Math.max(2.5, props.size / 11)}
				>
					<Text
						className={cn(
							"text-sm",
							props.isToday ? "font-bold text-accent" : "text-foreground",
						)}
					>
						{props.label}
					</Text>
				</ProgressRing>
			</View>
			<View className="h-3 flex-row items-center gap-0.5">
				{sessions > 0 && (
					<View className="h-1.5 w-1.5 rounded-full bg-accent" />
				)}
				{sessions > 1 && (
					<Text className="text-[10px] leading-3 text-muted">{sessions}</Text>
				)}
			</View>
		</View>
	);
}

/** "2 séances, journal 3 sur 5" for a screen reader */
export function dayMarkLabel(status: DayStatus | undefined): string {
	if (!status) return "";
	const parts: string[] = [];
	if (status.sessionsDone > 0) {
		parts.push(
			`${status.sessionsDone} séance${status.sessionsDone > 1 ? "s" : ""}`,
		);
	}
	if (status.journalTotal > 0) {
		parts.push(`journal ${status.journalFilled} sur ${status.journalTotal}`);
	}
	return parts.length > 0 ? parts.join(", ") : "rien de noté";
}
