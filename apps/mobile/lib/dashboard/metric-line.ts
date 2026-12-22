// The geometry of a small line chart: where each value lands in its box, and the smooth line through a run
// of values. The curve is monotone between two values: it goes through each of them and never above or
// below what was noted. Pure, unit-tested with `npm test`.
import type { ChartPoint } from "./metrics-data.ts";

export type LineGeometry = {
	/** One per run of at least two values: its curve, and the same curve closed on the floor */
	curves: { line: string; area: string }[];
	/** The values noted alone, between two gaps */
	isolated: ChartPoint[];
	/** The last value noted, not always at the right edge */
	latest: ChartPoint | null;
	/** Top of the highest value drawn */
	peak: number;
};

/** The part of the drawing that holds the values, in points; the areas go down to the floor */
export type LineBox = {
	left: number;
	right: number;
	top: number;
	bottom: number;
	floor: number;
};

const round = (value: number) => Math.round(value * 100) / 100;
const pair = (x: number, y: number) => `${round(x)} ${round(y)}`;

/** The slope of the curve at each value (Steffen's method): flat on a peak, a dip or a plateau */
function slopesOf(run: ChartPoint[]): number[] {
	const steps = run
		.slice(1)
		.map((point, index) => (point.y - run[index].y) / (point.x - run[index].x));
	const slopes = run.map((point, index) => {
		if (index === 0 || index === run.length - 1) return 0;
		const before = steps[index - 1];
		const after = steps[index];
		if (before * after <= 0) return 0;
		const widthBefore = point.x - run[index - 1].x;
		const widthAfter = run[index + 1].x - point.x;
		const mean =
			(before * widthAfter + after * widthBefore) / (widthBefore + widthAfter);
		return (
			Math.sign(mean) *
			Math.min(Math.abs(mean), 2 * Math.abs(before), 2 * Math.abs(after))
		);
	});
	// The ends follow their only neighbor; two values alone make a straight line
	const last = run.length - 1;
	if (last === 1) return [steps[0], steps[0]];
	slopes[0] = (3 * steps[0] - slopes[1]) / 2;
	slopes[last] = (3 * steps[last - 1] - slopes[last - 1]) / 2;
	return slopes;
}

/** The SVG path of a run of at least two values, already placed in the drawing, oldest first */
export function smoothPath(run: ChartPoint[]): string {
	const slopes = slopesOf(run);
	return run
		.map((point, index) => {
			if (index === 0) return `M${pair(point.x, point.y)}`;
			const from = run[index - 1];
			const third = (point.x - from.x) / 3;
			return `C${[
				pair(from.x + third, from.y + slopes[index - 1] * third),
				pair(point.x - third, point.y - slopes[index] * third),
				pair(point.x, point.y),
			].join(" ")}`;
		})
		.join("");
}

/** Everything to draw. A gap between two runs stays a gap, for the line and for the area under it. */
export function lineGeometry(runs: ChartPoint[][], box: LineBox): LineGeometry {
	const placed = runs
		.filter((run) => run.length > 0)
		.map((run) =>
			run.map((point) => ({
				x: box.left + point.x * (box.right - box.left),
				y: box.bottom - point.y * (box.bottom - box.top),
			})),
		);
	return {
		curves: placed
			.filter((run) => run.length > 1)
			.map((run) => {
				const line = smoothPath(run);
				const end = pair(run[run.length - 1].x, box.floor);
				return { line, area: `${line}L${end}L${pair(run[0].x, box.floor)}Z` };
			}),
		isolated: placed.filter((run) => run.length === 1).map((run) => run[0]),
		latest: placed.at(-1)?.at(-1) ?? null,
		peak: Math.min(box.bottom, ...placed.flat().map((point) => point.y)),
	};
}
