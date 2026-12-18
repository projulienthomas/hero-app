import { Button } from "heroui-native";
import { View } from "react-native";

import { TimerSoundToggle } from "@/components/timer-sound-toggle";
import { Text } from "@/components/ui/text";
import {
	formatRest,
	remainingSeconds,
	restEndsAt,
	restPhase,
	type RestTimer,
} from "@/lib/session/rest";
import { useEndSignal } from "@/lib/timer/end-alert";
import { cn } from "@/lib/utils";

// Rest between two sets. The time left is read from the stored timer on every render, so it is right
// after a background or a kill; sound and haptics fire once per phase change, in the foreground only
// (lib/timer/end-alert.ts).
export function RestPanel(props: {
	timer: RestTimer;
	now: number;
	nextLabel: string | null;
	onAdjust: (deltaSeconds: number) => void;
	onSkip: () => void;
}) {
	const phase = restPhase(props.timer, props.now);
	const left = remainingSeconds(props.timer, props.now);
	const signal = useEndSignal(
		phase === "resting" ? "running" : phase,
		restEndsAt(props.timer),
	);

	return (
		<View
			className={cn(
				"rounded-card px-4 py-5 items-center",
				phase === "done" ? "bg-accent-soft" : "bg-default",
			)}
		>
			<TimerSoundToggle
				isMuted={signal.isMuted}
				onToggle={signal.toggleMuted}
				className="absolute top-3 left-3"
			/>

			<Text className="text-sm text-muted">
				{phase === "done"
					? "Repos terminé"
					: phase === "ready"
						? "Prépare-toi"
						: "Repos"}
			</Text>
			<Text
				className={cn(
					"text-5xl font-semibold my-1",
					phase === "done" && "text-accent",
				)}
				style={{ fontVariant: ["tabular-nums"] }}
				accessibilityLiveRegion="polite"
			>
				{phase === "done" ? "C'est parti" : formatRest(left)}
			</Text>
			{props.nextLabel && (
				<Text className="text-sm text-muted mb-3">
					Ensuite : {props.nextLabel}
				</Text>
			)}

			{phase !== "done" && (
				<View className="flex-row gap-2">
					<Button
						variant="secondary"
						size="sm"
						onPress={() => props.onAdjust(-15)}
					>
						<Button.Label>−15 s</Button.Label>
					</Button>
					<Button
						variant="secondary"
						size="sm"
						onPress={() => props.onAdjust(15)}
					>
						<Button.Label>+15 s</Button.Label>
					</Button>
					<Button variant="ghost" size="sm" onPress={props.onSkip}>
						<Button.Label>Passer</Button.Label>
					</Button>
				</View>
			)}
		</View>
	);
}
