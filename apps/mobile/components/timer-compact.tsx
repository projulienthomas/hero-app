import { useState } from "react";
import { View } from "react-native";

import { ProgressRing } from "@/components/progress-ring";
import { TimerSoundToggle } from "@/components/timer-sound-toggle";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { format } from "@/lib/timer/countdown";
import { useEndSignal } from "@/lib/timer/end-alert";
import { useCountdown } from "@/lib/timer/use-countdown";
import { cn } from "@/lib/utils";

// The rest on the exercise screen: the timer (ADR-0007) started with the slot's rest. It is the same
// countdown as the timer screen, kept on the device, so it survives the background and a relaunch, and
// its end is notified with the app closed.
export function TimerCompact(props: {
	durationSeconds: number;
	/** What the countdown measures while it runs: « Repos » by default, « Tenue » for a hold */
	label?: string;
}) {
	const timer = useCountdown();
	const signal = useEndSignal(timer.phase, timer.endsAt);

	// The countdown is shared by every screen: one that ended before this exercise opened is not its own
	const [openedAt] = useState(() => Date.now());
	const isOver = timer.phase === "done";
	const isDone = isOver && (timer.endsAt === null || timer.endsAt >= openedAt);
	const isActive = timer.countdown !== null && !isOver;
	const label =
		timer.phase === "paused"
			? "En pause"
			: timer.phase === "ready"
				? "Prépare-toi"
				: isDone
					? "Terminé"
					: (props.label ?? "Repos");
	const digits =
		timer.remainingSeconds !== null && isActive
			? format(timer.remainingSeconds)
			: format(props.durationSeconds);

	return (
		<View
			className={cn(
				"mb-4 flex-row items-center gap-4 rounded-card px-4 py-4",
				isDone ? "bg-accent-soft" : "bg-surface",
			)}
		>
			<ProgressRing
				value={isActive ? timer.remainingShare : isDone ? 0 : 1}
				size={88}
				strokeWidth={6}
				accessibilityLabel={`${label}, ${digits}`}
			>
				<Text
					className={cn("text-xl font-semibold", isDone && "text-accent")}
					accessibilityLiveRegion="polite"
				>
					{isDone ? "0:00" : digits}
				</Text>
			</ProgressRing>

			<View className="flex-1 gap-2">
				<Text className="text-sm text-muted">{label}</Text>
				<View className="flex-row flex-wrap items-center gap-2">
					{isActive ? (
						<>
							<Button
								variant="secondary"
								size="sm"
								onPress={() => timer.adjust(15)}
							>
								<Button.Label>+15 s</Button.Label>
							</Button>
							<Button variant="ghost" size="sm" onPress={timer.reset}>
								<Button.Label>Arrêter</Button.Label>
							</Button>
						</>
					) : (
						<Button
							variant="secondary"
							size="sm"
							isDisabled={timer.isLoading}
							onPress={() =>
								timer.startWith(props.durationSeconds, { remember: false })
							}
						>
							<Button.Label>{isDone ? "Relancer" : "Démarrer"}</Button.Label>
						</Button>
					)}
				</View>
			</View>

			<TimerSoundToggle
				isMuted={signal.isMuted}
				onToggle={signal.toggleMuted}
			/>
		</View>
	);
}
