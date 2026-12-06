// What the timer's small surfaces show (ADR-0007): the pill laid over the signed-in screens while a
// countdown is active, and the timer row of the home screen. Both read the one countdown kept on the
// device; this only turns it into words and digits, and says where the pill goes. Pure, unit-tested
// with `npm test`.
import {
	endsAt,
	format,
	phase,
	remainingSeconds,
	type Countdown,
} from "./countdown.ts";

/** How long "Terminé" stays shown after the end, before the surfaces go back to idle */
export const DONE_VISIBLE_MS = 15_000;

export type ActiveSummary = {
	kind: "running" | "ready" | "paused" | "done";
	remainingSeconds: number;
	/** "1:30" */
	digits: string;
	/** "En cours", "Prépare-toi", "En pause", "Terminé" */
	stateLabel: string;
	/** Read by VoiceOver / TalkBack: "Minuteur en cours : reste 1 minute 30 secondes" */
	accessibilityLabel: string;
	/** Milliseconds until "Terminé" gives way to idle; null while the countdown is not over */
	doneHidesInMs: number | null;
};

export type IdleSummary = {
	kind: "idle";
	/** The last duration started, null when none was */
	lastSeconds: number | null;
	accessibilityLabel: string;
};

export type TimerSummary = IdleSummary | ActiveSummary;

const STATE_LABELS: Record<ActiveSummary["kind"], string> = {
	running: "En cours",
	ready: "Prépare-toi",
	paused: "En pause",
	done: "Terminé",
};

const plural = (count: number, word: string) =>
	`${count} ${word}${count > 1 ? "s" : ""}`;

/** 90 → "1 minute 30 secondes", for screen readers */
export function spokenDuration(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	const parts: string[] = [];
	if (hours > 0) parts.push(plural(hours, "heure"));
	if (minutes > 0) parts.push(plural(minutes, "minute"));
	if (rest > 0 || parts.length === 0) parts.push(plural(rest, "seconde"));
	return parts.join(" ");
}

/**
 * The countdown as the pill and the home row show it. Idle when there is none, or when it ended more
 * than DONE_VISIBLE_MS ago.
 */
export function summarize(
	countdown: Countdown | null,
	recent: number[],
	now: number,
): TimerSummary {
	const lastSeconds = recent[0] ?? null;
	const idle: IdleSummary = {
		kind: "idle",
		lastSeconds,
		accessibilityLabel:
			lastSeconds === null
				? "Minuteur"
				: `Minuteur, dernière durée ${spokenDuration(lastSeconds)}`,
	};
	if (!countdown) return idle;

	const kind = phase(countdown, now);
	const left = remainingSeconds(countdown, now);
	const base = {
		kind,
		remainingSeconds: left,
		digits: format(left),
		stateLabel: STATE_LABELS[kind],
	};
	if (kind === "done") {
		// When it reached zero: also right for a paused countdown shortened to its pause
		const endedAt = countdown.startedAt + countdown.durationSeconds * 1000;
		const shownFor = Math.max(0, now - endedAt);
		if (shownFor >= DONE_VISIBLE_MS) return idle;
		return {
			...base,
			accessibilityLabel: "Minuteur terminé",
			doneHidesInMs: DONE_VISIBLE_MS - shownFor,
		};
	}
	const status = kind === "paused" ? "en pause" : "en cours";
	return {
		...base,
		accessibilityLabel: `Minuteur ${status} : reste ${spokenDuration(left)}`,
		doneHidesInMs: null,
	};
}

/**
 * How long the pill stays shown from now without anything else changing: null when it is not shown,
 * Infinity while the countdown is paused, until « Terminé » gives way otherwise.
 */
export function pillShownForMs(
	countdown: Countdown | null,
	now: number,
): number | null {
	const summary = summarize(countdown, [], now);
	if (summary.kind === "idle" || !countdown) return null;
	if (summary.kind === "done") return summary.doneHidesInMs;
	const end = endsAt(countdown);
	return end === null ? Infinity : end + DONE_VISIBLE_MS - now;
}

/**
 * Routes that already show the countdown, or keep their bottom for their own actions: their path from
 * `app/(protected)`, groups left out
 */
export const PILL_HIDDEN_ON = [
	"timer",
	"logged-exercise/new",
	"guided-session",
];

/**
 * Whether the pill shows on the route of these segments (`useSegments()`, from the root: groups such
 * as "(protected)" and "(tabs)" included) and whether a tab bar is under it.
 */
export function pillPlacement(segments: readonly string[]): {
	isVisible: boolean;
	isAboveTabBar: boolean;
} {
	const path = segments
		.filter((segment) => !/^\(.*\)$/.test(segment))
		.join("/");
	return {
		isVisible: !PILL_HIDDEN_ON.includes(path),
		isAboveTabBar: segments.includes("(tabs)"),
	};
}

// The bottom tab bar's own height (React Navigation's JavaScript tabs): 49 pt, 32 pt on an iPhone in
// landscape, plus the bottom safe area
const TAB_BAR_HEIGHT = 49;
const TAB_BAR_HEIGHT_COMPACT = 32;
/** Space between the pill and what is under it */
export const PILL_GAP = 10;
/** The pill's height and its gap: the room a screen leaves after its content while the pill shows */
export const PILL_ROOM = 40 + PILL_GAP;

/** Distance from the bottom of the window to the bottom of the pill */
export function pillBottom(options: {
	isAboveTabBar: boolean;
	insetBottom: number;
	isCompactTabBar: boolean;
}): number {
	const tabBar = options.isAboveTabBar
		? options.isCompactTabBar
			? TAB_BAR_HEIGHT_COMPACT
			: TAB_BAR_HEIGHT
		: 0;
	return tabBar + options.insetBottom + PILL_GAP;
}
