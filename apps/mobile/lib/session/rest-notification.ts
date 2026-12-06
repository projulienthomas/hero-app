// End-of-rest local notification, for when the app is in the background or killed: the "rest-timer"
// end alert of lib/timer/end-alert.ts. Every change to the timer replaces it, a skipped or finished rest
// cancels it. In the foreground the guided session screen plays its own sound and haptics. The rest's
// Live Activity (ADR-0008) follows the same calls, so the Island and the notification always agree.
import { scheduleEndAlert } from "@/lib/timer/end-alert";
import { syncLiveActivity } from "@/lib/timer/live-activity";
import { activityUrl } from "@/lib/timer/live-activity-content";

import { restEndsAt, type RestTimer } from "./rest";

/** `sessionId`: the guided session a tap on the Live Activity opens */
export function scheduleRestNotification(
	timer: RestTimer | null,
	nextLabel: string | null,
	sessionId?: string,
) {
	scheduleEndAlert("rest-timer", timer ? restEndsAt(timer) : null, {
		title: "Repos terminé",
		body: nextLabel ? `À toi : ${nextLabel}` : "Série suivante",
	});
	syncLiveActivity(
		"rest",
		timer
			? {
					countdown: { ...timer, pausedAt: null },
					detail: nextLabel ? `Ensuite : ${nextLabel}` : null,
					url: activityUrl("rest", sessionId),
				}
			: null,
	);
}
