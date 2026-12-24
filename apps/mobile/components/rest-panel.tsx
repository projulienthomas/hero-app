import { View } from "react-native";

import { TimerSoundToggle } from "@/components/timer-sound-toggle";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
	formatRest,
	remainingSeconds,
	restEndsAt,
	restPhase,
	type RestTimer,
} from "@/lib/session/rest";
import { useEndSignal } from "@/lib/timer/end-alert";

// Rest between two sets, one line above the button of the next one: the set is already on screen, and can
// be done before the end. The time left is read from the stored timer on every render, so it is right
// after a background or a kill; sound and haptics fire once per phase change, in the foreground only
// (lib/timer/end-alert.ts).
export function RestPanel(props: {
	timer: RestTimer;
	now: number;
	onAdjust: (deltaSeconds: number) => void;
	onSkip: () => void;
}) {
	const phase = restPhase(props.timer, props.now);
	const left = remainingSeconds(props.timer, props.now);
	const signal = useEndSignal(
		phase === "resting" ? "running" : phase,
		restEndsAt(props.timer),
	);
	if (phase === "done") return null;

	return (
		<View className="flex-row flex-wrap items-center justify-between gap-x-2">
			<View className="shrink flex-row flex-wrap items-center gap-x-2">
				<TimerSoundToggle
					isMuted={signal.isMuted}
					onToggle={signal.toggleMuted}
				/>
				<Text className="text-muted">
					{phase === "ready" ? "Prépare-toi" : "Repos"}
				</Text>
				<Text
					className="text-2xl font-semibold"
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{formatRest(left)}
				</Text>
			</View>
			<View className="flex-row items-center">
				<Button variant="ghost" size="sm" onPress={() => props.onAdjust(15)}>
					<Button.Label>+15 s</Button.Label>
				</Button>
				<Button variant="ghost" size="sm" onPress={props.onSkip}>
					<Button.Label>Passer</Button.Label>
				</Button>
			</View>
		</View>
	);
}
