// End of a countdown (ADR-0007). In the background or with the app killed: one local notification per
// countdown, with a fixed id ("rest-timer" for the guided session's rest, "timer" for the timer screen),
// replaced on every change and cancelled when the countdown stops. In the foreground nothing is shown
// (lib/notifications.ts): the screen plays a sound and haptics instead, with `useEndSignal`.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import { useEffect, useRef, useState } from "react";

import { ensurePermission, notificationsAvailable } from "@/lib/notifications";

import type { CountdownPhase } from "./countdown";

export type EndAlertId = "rest-timer" | "timer";

// Schedules run one after the other, per id, so only the latest countdown survives
const queues: Record<EndAlertId, Promise<void>> = {
	"rest-timer": Promise.resolve(),
	timer: Promise.resolve(),
};

/**
 * Replaces the notification of this id with one at `endsAt` (epoch ms); null only cancels it. The
 * permission is asked the first time.
 */
export function scheduleEndAlert(
	id: EndAlertId,
	endsAt: number | null,
	content: { title: string; body: string },
) {
	queues[id] = queues[id]
		.then(async () => {
			if (!notificationsAvailable()) return;
			await Notifications.cancelScheduledNotificationAsync(id);
			if (endsAt === null) return;
			// iOS rejects a date already in the past
			if (endsAt <= Date.now() + 1000) return;
			if (!(await ensurePermission())) return;
			await Notifications.scheduleNotificationAsync({
				identifier: id,
				content: { ...content, sound: true },
				trigger: {
					type: Notifications.SchedulableTriggerInputTypes.DATE,
					date: new Date(endsAt),
				},
			});
		})
		.catch((error) => console.warn("End of countdown notification:", error));
	return queues[id];
}

export function cancelEndAlert(id: EndAlertId) {
	return scheduleEndAlert(id, null, { title: "", body: "" });
}

// Shared by the rest panel and the timer screens: one preference for the sound
const MUTED_KEY = "timer_isMuted";
const audioSource = require("../../assets/ding.mp3");

// Past this delay after the end, the countdown ended while the app was away: the notification already
// rang, coming back does not ring again
const LATE_MS = 3000;

/**
 * Sound and haptics in the foreground, once per phase change: a light tap when the last seconds start,
 * a success tap and the sound at the end. Opening a screen mid-countdown or after its end gives no
 * signal. Also the sound on / off preference, kept on the device.
 */
export function useEndSignal(
	phase: CountdownPhase | null,
	endsAt: number | null,
) {
	const player = useAudioPlayer(audioSource);
	const [isMuted, setIsMuted] = useState(false);
	const lastPhase = useRef<CountdownPhase | null>(null);

	const toggleMuted = () => {
		const next = !isMuted;
		setIsMuted(next);
		AsyncStorage.setItem(MUTED_KEY, JSON.stringify(next)).catch(() => {});
	};

	useEffect(() => {
		AsyncStorage.getItem(MUTED_KEY)
			.then((value) => value !== null && setIsMuted(JSON.parse(value)))
			.catch(() => {});
	}, []);

	useEffect(() => {
		const previous = lastPhase.current;
		lastPhase.current = phase;
		if (previous === null || previous === phase) return;
		if (previous === "paused") return;
		if (phase === "ready") {
			Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		}
		if (phase === "done") {
			if (endsAt !== null && Date.now() - endsAt > LATE_MS) return;
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
			if (!isMuted) {
				player.seekTo(0);
				player.play();
			}
		}
	}, [phase]);

	return { isMuted, toggleMuted };
}
