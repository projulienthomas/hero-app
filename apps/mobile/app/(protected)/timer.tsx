import { Picker } from "@expo/ui/community/picker";
import { useKeepAwake } from "expo-keep-awake";
import { Button } from "heroui-native";
import { Pressable, ScrollView, View } from "react-native";

import { ProgressRing } from "@/components/progress-ring";
import { TimerSoundToggle } from "@/components/timer-sound-toggle";
import { Text } from "@/components/ui/text";
import { format, type CountdownPhase } from "@/lib/timer/countdown";
import { useEndSignal } from "@/lib/timer/end-alert";
import {
	DEFAULT_SECONDS,
	MAX_MINUTES,
	MIN_SECONDS,
	PRESET_SECONDS,
	joinDuration,
	recentChips,
	splitDuration,
} from "@/lib/timer/presets";
import { useCountdown } from "@/lib/timer/use-countdown";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

const MINUTES = Array.from({ length: MAX_MINUTES + 1 }, (_, i) => i);
const SECONDS = Array.from({ length: 60 }, (_, i) => i);

const PHASE_LABELS: Record<CountdownPhase, string> = {
	running: "En cours",
	ready: "Prépare-toi",
	paused: "En pause",
	done: "Terminé",
};

// Rendered only while the countdown runs: the screen stays on
function KeepScreenOn() {
	useKeepAwake("timer");
	return null;
}

function DurationChip(props: {
	seconds: number;
	selected: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityState={{ selected: props.selected }}
			className={cn(
				"rounded-full px-4 py-2",
				props.selected ? "bg-accent" : "bg-default",
			)}
		>
			<Text
				className={cn(
					"font-semibold",
					props.selected ? "text-accent-foreground" : "text-foreground",
				)}
			>
				{format(props.seconds)}
			</Text>
		</Pressable>
	);
}

// The timer (ADR-0007): a duration from the chips or the picker, then a countdown kept on the device.
// It goes on in the background and after the app is killed; its end is notified with the app closed.
export default function TimerPage() {
	const timer = useCountdown();
	const signal = useEndSignal(timer.phase, timer.endsAt);
	const themeColors = useThemeColors();

	const chosen = timer.durationSeconds ?? DEFAULT_SECONDS;
	const picked = splitDuration(chosen);
	const isIdle = timer.countdown === null;
	const isDone = timer.phase === "done";
	const isPaused = timer.phase === "paused";
	const chips = [...PRESET_SECONDS, ...recentChips(timer.recent)];

	const label = timer.phase ? PHASE_LABELS[timer.phase] : "Prêt";
	const digits = isIdle ? format(chosen) : format(timer.remainingSeconds ?? 0);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="items-center px-4 pt-6 pb-12 gap-6"
		>
			{timer.isRunning && <KeepScreenOn />}

			<View className="w-full items-end">
				<TimerSoundToggle
					isMuted={signal.isMuted}
					onToggle={signal.toggleMuted}
					className="bg-default"
				/>
			</View>

			<ProgressRing
				value={isIdle ? 1 : timer.remainingShare}
				size={260}
				strokeWidth={12}
				accessibilityLabel={`${label}, ${digits}`}
			>
				<Text className="text-sm text-muted">{label}</Text>
				<Text
					className={cn(
						"text-6xl font-semibold",
						isDone && "text-accent",
						isPaused && "text-muted",
					)}
					style={{ fontVariant: ["tabular-nums"] }}
					accessibilityLiveRegion="polite"
				>
					{digits}
				</Text>
			</ProgressRing>

			{isIdle && (
				<View className="w-full gap-4">
					<View className="flex-row flex-wrap justify-center gap-2">
						{chips.map((seconds) => (
							<DurationChip
								key={seconds}
								seconds={seconds}
								selected={seconds === chosen}
								onPress={() => timer.setDuration(seconds)}
							/>
						))}
					</View>

					<View className="flex-row items-center justify-center gap-4">
						<View className="flex-1 items-center">
							<Picker
								selectedValue={String(picked.minutes)}
								onValueChange={(value) =>
									timer.setDuration(joinDuration(Number(value), picked.seconds))
								}
								style={{ width: "100%" }}
							>
								{MINUTES.map((minute) => (
									<Picker.Item
										key={minute}
										label={String(minute)}
										value={String(minute)}
										color={themeColors.foreground}
									/>
								))}
							</Picker>
							<Text className="text-sm text-muted">min</Text>
						</View>
						<View className="flex-1 items-center">
							<Picker
								selectedValue={String(picked.seconds)}
								onValueChange={(value) =>
									timer.setDuration(joinDuration(picked.minutes, Number(value)))
								}
								style={{ width: "100%" }}
							>
								{SECONDS.map((second) => (
									<Picker.Item
										key={second}
										label={second.toString().padStart(2, "0")}
										value={String(second)}
										color={themeColors.foreground}
									/>
								))}
							</Picker>
							<Text className="text-sm text-muted">s</Text>
						</View>
					</View>

					<Button
						size="lg"
						isDisabled={timer.isLoading || chosen < MIN_SECONDS}
						onPress={() => timer.startWith(chosen)}
					>
						<Button.Label>Démarrer</Button.Label>
					</Button>
				</View>
			)}

			{!isIdle && !isDone && (
				<View className="w-full gap-3">
					<View className="flex-row gap-2">
						<Button
							variant="secondary"
							className="flex-1"
							onPress={() => timer.adjust(-15)}
						>
							<Button.Label>−15 s</Button.Label>
						</Button>
						<Button
							className="flex-1"
							onPress={isPaused ? timer.resume : timer.pause}
						>
							<Button.Label>{isPaused ? "Reprendre" : "Pause"}</Button.Label>
						</Button>
						<Button
							variant="secondary"
							className="flex-1"
							onPress={() => timer.adjust(15)}
						>
							<Button.Label>+15 s</Button.Label>
						</Button>
					</View>
					<Button variant="ghost" onPress={timer.reset}>
						<Button.Label>Réinitialiser</Button.Label>
					</Button>
				</View>
			)}

			{isDone && (
				<View className="w-full gap-3">
					<Button size="lg" onPress={() => timer.startWith(chosen)}>
						<Button.Label>Relancer</Button.Label>
					</Button>
					<Button variant="ghost" onPress={timer.reset}>
						<Button.Label>Réinitialiser</Button.Label>
					</Button>
				</View>
			)}
		</ScrollView>
	);
}
