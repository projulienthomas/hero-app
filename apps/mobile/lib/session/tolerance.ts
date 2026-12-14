// The effort tolerance of a slot (slots.tolerance): the limits the user wrote for an exercise, « douleur
// locale ≤ 3/10, revenue en 30 min au plus, pas plus forte le lendemain », and the consequence they
// wrote for when a feel goes past it. The app compares the feel noted for the exercise
// (lib/session/feel.ts) to those limits and shows the user's own consequence, word for word: it never
// adds advice of its own (principle 7). Pure, unit-tested with `npm test`.
import type { Feel } from "./feel.ts";
import { readFeel } from "./feel.ts";

export type Tolerance = {
	/** The highest pain allowed, 0-10 */
	pain_max?: number;
	/** The pain must come back down within these minutes */
	recovery_minutes?: number;
	/** The pain must not be stronger the next day */
	next_day?: boolean;
	/** What the user wrote to do when the tolerance is exceeded */
	consequence?: string;
};

/** The limits of a tolerance, as the database's private.valid_tolerance checks them */
export const TOLERANCE_LIMITS = {
	pain: { min: 0, max: 10 },
	recoveryMinutes: { min: 1, max: 1440 },
	consequenceMaxLength: 500,
} as const;

const inRange = (value: unknown, range: { min: number; max: number }) =>
	typeof value === "number" &&
	Number.isFinite(value) &&
	value >= range.min &&
	value <= range.max;

/**
 * The stored tolerance read back, only its known keys with valid values; null when nothing is left
 * (no tolerance, or one without any limit nor consequence).
 */
export function readTolerance(value: unknown): Tolerance | null {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		return null;
	const raw = value as Record<string, unknown>;
	const tolerance: Tolerance = {};
	if (inRange(raw.pain_max, TOLERANCE_LIMITS.pain))
		tolerance.pain_max = raw.pain_max as number;
	if (inRange(raw.recovery_minutes, TOLERANCE_LIMITS.recoveryMinutes))
		tolerance.recovery_minutes = raw.recovery_minutes as number;
	if (raw.next_day === true) tolerance.next_day = true;
	if (typeof raw.consequence === "string" && raw.consequence.trim() !== "")
		tolerance.consequence = raw.consequence
			.trim()
			.slice(0, TOLERANCE_LIMITS.consequenceMaxLength);
	return Object.keys(tolerance).length > 0 ? tolerance : null;
}

/** What is written on the slot: null when nothing is set */
export function toleranceToSave(tolerance: Tolerance | null): Tolerance | null {
	return readTolerance(tolerance);
}

/** Whether a tolerance has a limit a feel is compared to (a consequence alone has none) */
export function hasLimits(tolerance: Tolerance | null): boolean {
	return (
		tolerance !== null &&
		(tolerance.pain_max !== undefined ||
			tolerance.recovery_minutes !== undefined ||
			tolerance.next_day === true)
	);
}

export type ToleranceStatus = "within" | "exceeded" | "unknown";

/**
 * A feel against a tolerance:
 * - "exceeded" once one answered limit is past: a pain above pain_max, « pas revenue » when a
 *   recovery time is set, « plus forte le lendemain » when the next day is;
 * - otherwise "unknown" while a limit has no answer yet: no pain noted (RAS counts as 0), no answer
 *   about the recovery (RAS counts as recovered), no answer about the next day;
 * - otherwise "within". A tolerance without any limit is always "within".
 */
export function toleranceStatus(
	tolerance: Tolerance | null,
	value: unknown,
): ToleranceStatus {
	if (!tolerance || !hasLimits(tolerance)) return "within";
	const feel: Feel = readFeel(value) ?? {};
	const nothing = feel.level === "ok";
	const pain = feel.pain ?? (nothing ? 0 : undefined);
	const recovered = feel.recovered ?? (nothing ? true : undefined);
	let unknown = false;
	if (tolerance.pain_max !== undefined) {
		if (pain === undefined) unknown = true;
		else if (pain > tolerance.pain_max) return "exceeded";
	}
	if (tolerance.recovery_minutes !== undefined) {
		if (recovered === undefined) unknown = true;
		else if (!recovered) return "exceeded";
	}
	if (tolerance.next_day) {
		if (feel.worse_next_day === undefined) unknown = true;
		else if (feel.worse_next_day) return "exceeded";
	}
	return unknown ? "unknown" : "within";
}

/** Whether an exercise stays within its slot's tolerance: true without one, false when unknown */
export function isWithinTolerance(tolerance: unknown, feel: unknown): boolean {
	return toleranceStatus(readTolerance(tolerance), feel) === "within";
}

const plain = (value: number) => String(value).replace(".", ",");

/** « Douleur locale ≤ 3/10, revenue en 30 min au plus, pas plus forte le lendemain »; null without limits */
export function toleranceText(tolerance: Tolerance | null): string | null {
	if (!tolerance) return null;
	const parts: string[] = [];
	if (tolerance.pain_max !== undefined)
		parts.push(`douleur locale ≤ ${plain(tolerance.pain_max)}/10`);
	if (tolerance.recovery_minutes !== undefined)
		parts.push(`revenue en ${plain(tolerance.recovery_minutes)} min au plus`);
	if (tolerance.next_day) parts.push("pas plus forte le lendemain");
	if (parts.length === 0) return null;
	const text = parts.join(", ");
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * What is shown once a feel goes past the tolerance: the user's consequence as they wrote it, or a
 * neutral statement when they wrote none.
 */
export function exceededText(tolerance: Tolerance | null): string {
	return tolerance?.consequence ?? "Tolérance dépassée.";
}

/**
 * The « Routine express » notes one feel for the whole routine: it is compared to the tolerance its
 * exercises share, the one tolerance when every slot that has one has the same; null when they differ
 * (the feel is then compared to none) or none has one.
 */
export function sharedTolerance(values: unknown[]): Tolerance | null {
	const tolerances = values
		.map(readTolerance)
		.filter((tolerance): tolerance is Tolerance => tolerance !== null);
	if (tolerances.length === 0) return null;
	const first = JSON.stringify(tolerances[0]);
	return tolerances.every((tolerance) => JSON.stringify(tolerance) === first)
		? tolerances[0]
		: null;
}
