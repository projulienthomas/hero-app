import { useRouter } from "expo-router";
import { ChevronRight, Timer } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { ProgressRing } from "@/components/progress-ring";
import { Text } from "@/components/ui/text";
import { format } from "@/lib/timer/countdown";
import { summarize } from "@/lib/timer/summary";
import { useCountdown } from "@/lib/timer/use-countdown";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The timer's row on the home screen (ADR-0007): a shortcut with the last duration used when no
// countdown is active, the time left and its state while one runs, is paused or just ended. A tap opens
// the timer. It reads the same countdown as the timer screen and the pill.
export function TimerHomeEntry() {
	const router = useRouter();
	const colors = useThemeColors();
	// Only shows the countdown: the screens that change it keep its end notification
	const timer = useCountdown({ endAlert: false });
	// Read again when « Terminé » should give way: the countdown no longer ticks once it is over
	const [clock, setClock] = useState(0);

	const summary = summarize(
		timer.countdown,
		timer.recent,
		Math.max(timer.now, clock),
	);
	const hidesInMs = summary.kind === "done" ? summary.doneHidesInMs : null;

	useEffect(() => {
		if (hidesInMs === null) return;
		const timeout = setTimeout(() => setClock(Date.now()), hidesInMs + 50);
		return () => clearTimeout(timeout);
	}, [hidesInMs !== null]);

	return (
		<Pressable
			onPress={() => router.push("/timer")}
			accessibilityRole="button"
			accessibilityLabel={summary.accessibilityLabel}
			accessibilityHint="Ouvre le minuteur"
			className="flex-row items-center gap-3 rounded-2xl bg-surface px-4 py-3 active:opacity-70"
		>
			{summary.kind === "idle" ? (
				<View className="h-8 w-8 items-center justify-center rounded-full bg-default">
					<Timer size={16} color={colors.mutedForeground} />
				</View>
			) : (
				<ProgressRing
					value={summary.kind === "done" ? 0 : timer.remainingShare}
					size={32}
					strokeWidth={3.5}
				/>
			)}
			<View className="flex-1">
				<Text className="text-base font-medium">Minuteur</Text>
				<Text className="text-sm text-muted" numberOfLines={1}>
					{summary.kind !== "idle"
						? summary.stateLabel
						: summary.lastSeconds !== null
							? `Dernière durée : ${format(summary.lastSeconds)}`
							: "Lance un compte à rebours"}
				</Text>
			</View>
			{summary.kind !== "idle" && (
				<Text
					className={cn(
						"text-lg font-semibold",
						summary.kind === "paused" && "text-muted",
						summary.kind === "done" && "text-accent",
					)}
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{summary.digits}
				</Text>
			)}
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}
