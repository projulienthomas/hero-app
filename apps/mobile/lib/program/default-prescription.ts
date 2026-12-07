// The range a new slot starts with, the same as save_program_day gives a slot added to a day:
// 8-12 reps, or 30-45 seconds for a timed movement (a set's range is then in seconds).
// Pure, unit-tested with `npm test`.

/** How a movement is measured (movements.measure) */
export type Measure = "reps" | "duration";

/** The default range of one set: reps, or seconds for a timed movement */
export function defaultRange(measure: Measure | null | undefined): {
	min: number;
	max: number;
} {
	return measure === "duration" ? { min: 30, max: 45 } : { min: 8, max: 12 };
}
