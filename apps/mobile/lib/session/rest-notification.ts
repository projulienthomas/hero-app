// End-of-rest local notification, for when the app is in the background or killed: the "rest-timer"
// end alert of lib/timer/end-alert.ts. Every change to the timer replaces it, a skipped or finished rest
// cancels it. In the foreground the guided session screen plays its own sound and haptics.
import { scheduleEndAlert } from "@/lib/timer/end-alert";

import { restEndsAt, type RestTimer } from "./rest";

export function scheduleRestNotification(
	timer: RestTimer | null,
	nextLabel: string | null,
) {
	scheduleEndAlert("rest-timer", timer ? restEndsAt(timer) : null, {
		title: "Repos terminé",
		body: nextLabel ? `À toi : ${nextLabel}` : "Série suivante",
	});
}
