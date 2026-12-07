// What the statistics screen draws for a movement: one point per logged exercise with at least one set
// done, in the order of the session dates, the measure drawn (the load when the movement was ever logged
// with one, else the reps or the seconds) and the summary. Pure, unit-tested with `npm test`.

/** A logged exercise as the screen reads it: its session and its working sets in order */
export type LoggedHistoryItem = {
	sessionId: string;
	/** The session's date, as stored */
	date: string;
	sets: { weight: number; count: number }[];
};

export type StatsMetric = "load" | "reps" | "seconds";

export type MovementStats = {
	metric: StatsMetric;
	/** One per logged exercise with a set done, oldest first; `values[i]` is set i + 1 */
	points: { date: string; values: number[] }[];
	/** Distinct sessions with a set done */
	sessions: number;
	/** How many sets the longest performance had */
	setCount: number;
	max: number | null;
	min: number | null;
};

export function movementStats(
	history: LoggedHistoryItem[],
	measure: "reps" | "duration",
): MovementStats {
	// A set saved without reps (an empty row of an older build) is not a set
	const done = history
		.map((item) => ({ ...item, sets: item.sets.filter((s) => s.count > 0) }))
		.filter((item) => item.sets.length > 0)
		// By time, not by text: timestamps can differ in offset or in fractional seconds
		.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
	const loaded = done.some((item) => item.sets.some((s) => s.weight > 0));
	const metric: StatsMetric = loaded
		? "load"
		: measure === "duration"
			? "seconds"
			: "reps";
	const points = done.map((item) => ({
		date: item.date,
		values: item.sets.map((s) => (metric === "load" ? s.weight : s.count)),
	}));
	// A body weight set (0 kg) says nothing of the load lifted
	const values = points
		.flatMap((p) => p.values)
		.filter((v) => metric !== "load" || v > 0);
	return {
		metric,
		points,
		sessions: new Set(done.map((item) => item.sessionId)).size,
		setCount: Math.max(0, ...points.map((p) => p.values.length)),
		max: values.length > 0 ? Math.max(...values) : null,
		min: values.length > 0 ? Math.min(...values) : null,
	};
}

/**
 * The chart's Y axis: from a round value under the lowest point (0 when a point is at 0, such as a body
 * weight set of a weighted movement, left out of `min`) to a round value above the highest
 */
export function yDomain(stats: MovementStats): [number, number] {
	const plotsZero = stats.points.some((p) => p.values.some((v) => v <= 0));
	const low = plotsZero ? 0 : (stats.min ?? 0);
	return [
		Math.max(0, Math.floor(low / 10) * 10 - 10),
		Math.ceil((stats.max ?? 10) / 10) * 10 + 10,
	];
}
