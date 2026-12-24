import assert from "node:assert/strict";
import { test } from "node:test";

import { lineGeometry, smoothPath, type LineBox } from "./metric-line.ts";
import type { ChartPoint } from "./metrics-data.ts";

const BOX: LineBox = { left: 0, right: 130, top: 0, bottom: 100, floor: 110 };

const runOf = (first: number, ...values: number[]): ChartPoint[] =>
	values.map((y, index) => ({ x: (first + index) / 13, y }));

/** The numbers of a path, two by two: the start, then two controls and an end per segment */
function pointsOf(path: string): [number, number][] {
	const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
	return Array.from({ length: numbers.length / 2 }, (_, index) => [
		numbers[2 * index],
		numbers[2 * index + 1],
	]);
}

test("the curve goes through every value and stays between two neighbors", () => {
	const values = [0.3, 0.5, 0.4, 0.45, 1, 1, 0, 0.02, 0.9, 0.3];
	const { curves } = lineGeometry([runOf(2, ...values)], BOX);
	const points = pointsOf(curves[0].line);
	const measures = points.filter((_, index) => index % 3 === 0);
	assert.deepEqual(
		measures,
		values.map((value, index) => [
			20 + 10 * index,
			Math.round((1 - value) * 100),
		]),
	);
	// A Bézier curve stays inside its controls: bounded controls, no overshoot
	for (let index = 0; index + 3 < points.length; index += 3) {
		const [from, first, second, to] = points.slice(index, index + 4);
		const low = Math.min(from[1], to[1]) - 0.01;
		const high = Math.max(from[1], to[1]) + 0.01;
		for (const control of [first, second]) {
			assert.ok(control[1] >= low && control[1] <= high);
			assert.ok(control[0] > from[0] && control[0] < to[0]);
		}
	}
});

test("two values make a straight line, equal values a flat one", () => {
	assert.equal(
		smoothPath([
			{ x: 0, y: 0 },
			{ x: 30, y: 60 },
		]),
		"M0 0C10 20 20 40 30 60",
	);
	const { curves } = lineGeometry([runOf(0, 0.5, 0.5, 0.5)], BOX);
	assert.ok(pointsOf(curves[0].line).every(([, y]) => y === 50));
});

test("gaps stay empty and a value alone is only a point", () => {
	const { curves, isolated, latest } = lineGeometry(
		[runOf(0, 0.2, 0.4), runOf(4, 0.6), runOf(7, 0.5, 0.3, 0.1)],
		BOX,
	);
	assert.equal(curves.length, 2);
	const spans = curves.map(({ area }) => {
		const xs = pointsOf(area).map(([x]) => x);
		return [Math.min(...xs), Math.max(...xs)];
	});
	assert.deepEqual(spans, [
		[0, 10],
		[70, 90],
	]);
	assert.ok(curves[0].area.endsWith("L10 110L0 110Z"));
	assert.deepEqual(isolated, [{ x: 40, y: 40 }]);
	// Four days without a value at the end: the last one keeps its day
	assert.deepEqual(latest, { x: 90, y: 90 });
});

test("the last value can be alone, and nothing noted draws nothing", () => {
	const alone = lineGeometry([runOf(0, 0.2, 0.4), runOf(13, 1)], BOX);
	assert.deepEqual(alone.latest, { x: 130, y: 0 });
	assert.equal(alone.peak, 0);
	assert.deepEqual(lineGeometry([], BOX), {
		curves: [],
		isolated: [],
		latest: null,
		peak: 100,
	});
});
