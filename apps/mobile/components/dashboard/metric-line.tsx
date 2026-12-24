import { useId } from "react";
import Svg, {
	Circle,
	Defs,
	Line,
	LinearGradient,
	Path,
	Stop,
} from "react-native-svg";

import { lineGeometry } from "@/lib/dashboard/metric-line";
import type { ChartPoint } from "@/lib/dashboard/metrics-data";
import { useThemeColors } from "@/lib/theme";

const STROKE = 2;
/** The halo of the latest value: also the margin kept around the values, so that it is never cut */
const HALO = 7;

/**
 * The recent values of an indicator, as a smooth line over a light fill. The base line is the whole
 * period: a day without a value stays empty, also at the end, and a value between two gaps is a point.
 * The latest value has a ring and a halo, on its own day.
 */
export function MetricLine(props: {
	runs: ChartPoint[][];
	color: string;
	width: number;
	height: number;
}) {
	const { runs, color, width, height } = props;
	const colors = useThemeColors();
	const gradient = `metric-line-${useId()}`;
	const floor = height - 0.5;
	const { curves, isolated, latest, peak } = lineGeometry(runs, {
		left: HALO,
		right: width - HALO,
		top: HALO,
		bottom: floor - HALO,
		floor,
	});

	return (
		// iOS can keep the previous drawing of an SVG when its size or the theme changes: a new one is mounted
		<Svg key={`${color}-${width}x${height}`} width={width} height={height}>
			<Defs>
				{/* From the highest value to the base line: a low line is filled as softly as a high one */}
				<LinearGradient
					id={gradient}
					gradientUnits="userSpaceOnUse"
					x1={0}
					y1={peak}
					x2={0}
					y2={floor}
				>
					<Stop offset={0} stopColor={color} stopOpacity={0.24} />
					<Stop offset={0.5} stopColor={color} stopOpacity={0.1} />
					<Stop offset={1} stopColor={color} stopOpacity={0} />
				</LinearGradient>
			</Defs>
			<Line
				x1={0}
				x2={width}
				y1={floor}
				y2={floor}
				stroke={colors.mutedForeground}
				strokeOpacity={0.25}
				strokeWidth={1}
			/>
			{curves.map(({ area }) => (
				<Path key={area} d={area} fill={`url(#${gradient})`} />
			))}
			{curves.map(({ line }) => (
				<Path
					key={line}
					d={line}
					stroke={color}
					strokeWidth={STROKE}
					strokeLinecap="round"
					strokeLinejoin="round"
					fill="none"
				/>
			))}
			{isolated.map((point) => (
				<Circle
					key={point.x}
					cx={point.x}
					cy={point.y}
					r={STROKE}
					fill={color}
				/>
			))}
			{latest && (
				<>
					<Circle
						cx={latest.x}
						cy={latest.y}
						r={HALO}
						fill={color}
						fillOpacity={0.18}
					/>
					<Circle
						cx={latest.x}
						cy={latest.y}
						r={3.25}
						fill={colors.popover}
						stroke={color}
						strokeWidth={STROKE}
					/>
				</>
			)}
		</Svg>
	);
}
