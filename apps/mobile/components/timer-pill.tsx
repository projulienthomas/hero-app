import { useRouter, useSegments } from "expo-router";
import { Pause, Timer } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/text";
import type { TimerState } from "@/lib/timer/presets";
import {
	loadTimerState,
	peekTimerState,
	subscribeTimerState,
} from "@/lib/timer/storage";
import {
	PILL_ROOM,
	pillBottom,
	pillPlacement,
	pillShownForMs,
	summarize,
} from "@/lib/timer/summary";
import { useCountdown } from "@/lib/timer/use-countdown";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The timer (ADR-0007) laid over the signed-in screens while a countdown runs or is paused, and for a
// moment once it is over: the time left, and a tap opens the timer. It reads the same countdown as the
// timer screen, from the clock, so both always show the same time. Mounted once, after the stack of
// the signed-in layout; hidden on the screens that already show the countdown or keep their bottom for
// their own actions, and placed above the tab bar on the tabs.
export function TimerPill() {
	const router = useRouter();
	const segments = useSegments();
	const insets = useSafeAreaInsets();
	const window = useWindowDimensions();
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
	const placement = pillPlacement(segments);
	const hidesInMs = summary.kind === "done" ? summary.doneHidesInMs : null;
	const isPaused = summary.kind === "paused";
	const bottom = pillBottom({
		isAboveTabBar: placement.isAboveTabBar,
		insetBottom: insets.bottom,
		isCompactTabBar:
			Platform.OS === "ios" && !Platform.isPad && window.width > window.height,
	});

	useEffect(() => {
		if (hidesInMs === null) return;
		const timeout = setTimeout(() => setClock(Date.now()), hidesInMs + 50);
		return () => clearTimeout(timeout);
	}, [hidesInMs !== null]);

	if (timer.isLoading || summary.kind === "idle" || !placement.isVisible) {
		return null;
	}

	return (
		<View
			className="absolute left-0 right-0 z-50 items-center"
			style={{ bottom, elevation: 8, pointerEvents: "box-none" }}
		>
			<Pressable
				onPress={() => router.push("/timer")}
				accessibilityRole="button"
				accessibilityLabel={summary.accessibilityLabel}
				accessibilityHint="Ouvre le minuteur"
				hitSlop={6}
				className={cn(
					"flex-row items-center gap-2 rounded-full px-4 py-2 shadow-lg active:opacity-80",
					isPaused ? "border border-border bg-surface" : "bg-accent",
				)}
			>
				{isPaused ? (
					<Pause size={16} color={colors.mutedForeground} />
				) : (
					<Timer size={16} color={colors.accentForeground} />
				)}
				<Text
					className={cn(
						"text-base font-semibold",
						isPaused ? "text-foreground" : "text-accent-foreground",
					)}
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{summary.kind === "done" ? summary.stateLabel : summary.digits}
				</Text>
				{isPaused && (
					<Text className="text-sm text-muted">{summary.stateLabel}</Text>
				)}
			</Pressable>
		</View>
	);
}

/**
 * The room a screen leaves after its content while the pill shows, so that it never covers the last
 * row or the buttons at the end. Follows the countdown's changes and its end, without the pill's tick.
 */
export function useTimerPillRoom() {
	const [state, setState] = useState<TimerState | null>(() => peekTimerState());
	const [now, setNow] = useState(() => Date.now());

	const shownForMs = pillShownForMs(state?.countdown ?? null, now);

	useEffect(() => {
		let cancelled = false;
		const unsubscribe = subscribeTimerState((next) => {
			setState(next);
			setNow(Date.now());
		});
		loadTimerState().then((loaded) => {
			if (cancelled) return;
			setState(loaded);
			setNow(Date.now());
		});
		return () => {
			cancelled = true;
			unsubscribe();
		};
	}, []);

	// Read the clock again when the pill gives way
	useEffect(() => {
		if (shownForMs === null || !Number.isFinite(shownForMs)) return;
		const timeout = setTimeout(() => setNow(Date.now()), shownForMs + 50);
		return () => clearTimeout(timeout);
	}, [shownForMs]);

	return shownForMs === null ? 0 : PILL_ROOM;
}
