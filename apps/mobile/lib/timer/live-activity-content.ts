// What the Live Activity of a countdown shows (ADR-0008): the countdown of the engine (ADR-0007) turned
// into the props of the activity, and what to do with the activity at this instant (show it, end it now,
// or end it showing "terminé"). The system draws the ticking time itself from `startedAt` and `endsAt`;
// the app only writes when the countdown changes. Pure, unit-tested with `npm test`.
import {
	format,
	parseCountdown,
	phase,
	remainingSeconds,
	remainingShare,
	type Countdown,
} from "./countdown.ts";
import { DONE_VISIBLE_MS } from "./summary.ts";

/** One activity per countdown: the timer's, and the rest of the guided session */
export type ActivityKind = "timer" | "rest";

export const ACTIVITY_KINDS: readonly ActivityKind[] = ["timer", "rest"];

/** The app's URL scheme (`scheme` in app.config.ts): a tap on the activity opens this screen */
export const URL_SCHEME = "hero-app";

/**
 * The accent to write and draw with (`--accent-text` in global.css, light and dark) as hex: the activity is drawn by the
 * system, which takes no oklch. The tests check them against global.css.
 */
export const ACCENT_LIGHT = "#005dcb";
export const ACCENT_DARK = "#8bbeff";

/** What the app keeps about the activity of a countdown, to draw it or end it after a relaunch */
export type ActivityInput = {
	countdown: Countdown;
	/** A short neutral line under the title ("Ensuite : …"); null gives the default of the kind */
	detail: string | null;
	/** Opened by a tap on the activity */
	url: string;
};

/** The props of the activity: numbers and strings only, read by the layout in the widget extension */
export type ActivityProps = {
	/** "Minuteur", "Repos" */
	title: string;
	/** "Minuteur terminé", "Repos terminé" */
	doneTitle: string;
	/** Empty when there is nothing to add */
	detail: string;
	state: "running" | "paused" | "done";
	/** Epoch ms: the bounds the system counts between while it runs */
	startedAt: number;
	endsAt: number;
	/** The digits shown while paused ("1:30"), "0:00" once over */
	remaining: string;
	/** Share of the duration left while paused (0 to 1), for the bar; 1 running, 0 once over */
	progress: number;
	accent: string;
	accentDark: string;
};

export type ActivityPlan =
	/** No countdown: end the activity, without a last state */
	| { action: "end" }
	/**
	 * Start or update the activity. `staleDate`: when the system considers it out of date (its end), null
	 * while paused. `reviewAt`: when to look at it again (its end), null while paused.
	 */
	| {
			action: "show";
			props: ActivityProps;
			staleDate: number | null;
			reviewAt: number | null;
	  }
	/** Over: end it on its last state, removed from the lock screen at `dismissAt` (now when null) */
	| { action: "finish"; props: ActivityProps; dismissAt: number | null };

const TITLES: Record<ActivityKind, { title: string; doneTitle: string }> = {
	timer: { title: "Minuteur", doneTitle: "Minuteur terminé" },
	rest: { title: "Repos", doneTitle: "Repos terminé" },
};

/** Where a tap on the activity leads: the timer screen, or the guided session of the rest */
export function activityUrl(kind: ActivityKind, sessionId?: string): string {
	if (kind === "rest" && sessionId) {
		return `${URL_SCHEME}://guided-session?sessionId=${encodeURIComponent(sessionId)}`;
	}
	return `${URL_SCHEME}://timer`;
}

/** The activity of this countdown at `now`; a countdown that ended DONE_VISIBLE_MS ago ends at once */
export function planActivity(
	kind: ActivityKind,
	input: ActivityInput | null,
	now: number,
): ActivityPlan {
	if (!input) return { action: "end" };
	const { countdown } = input;
	const current = phase(countdown, now);
	// When it reaches zero: also right for a paused countdown shortened to its pause
	const endsAt = countdown.startedAt + countdown.durationSeconds * 1000;
	const detail =
		input.detail ??
		(kind === "timer" ? `Durée : ${format(countdown.durationSeconds)}` : "");
	const base = {
		...TITLES[kind],
		detail,
		startedAt: countdown.startedAt,
		endsAt,
		accent: ACCENT_LIGHT,
		accentDark: ACCENT_DARK,
	};

	if (current === "done") {
		const dismissAt = endsAt + DONE_VISIBLE_MS;
		return {
			action: "finish",
			props: { ...base, state: "done", remaining: format(0), progress: 0 },
			dismissAt: dismissAt > now ? dismissAt : null,
		};
	}
	if (current === "paused") {
		return {
			action: "show",
			props: {
				...base,
				state: "paused",
				remaining: format(remainingSeconds(countdown, now)),
				progress: Math.round(remainingShare(countdown, now) * 1000) / 1000,
			},
			staleDate: null,
			reviewAt: null,
		};
	}
	return {
		action: "show",
		props: {
			...base,
			state: "running",
			remaining: format(countdown.durationSeconds),
			progress: 1,
		},
		staleDate: endsAt,
		reviewAt: endsAt,
	};
}

/** The inputs kept on the device, read back: anything unusable is left out */
export function parseActivityInputs(
	value: unknown,
): Partial<Record<ActivityKind, ActivityInput>> {
	if (!value || typeof value !== "object") return {};
	const raw = value as Record<string, unknown>;
	const inputs: Partial<Record<ActivityKind, ActivityInput>> = {};
	for (const kind of ACTIVITY_KINDS) {
		const entry = raw[kind];
		if (!entry || typeof entry !== "object") continue;
		const fields = entry as Record<string, unknown>;
		const countdown = parseCountdown(fields.countdown);
		if (!countdown || typeof fields.url !== "string") continue;
		inputs[kind] = {
			countdown,
			detail: typeof fields.detail === "string" ? fields.detail : null,
			url: fields.url,
		};
	}
	return inputs;
}
