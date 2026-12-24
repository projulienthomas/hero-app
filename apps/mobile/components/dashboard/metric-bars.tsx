import Svg, { Circle, Line, Path, Rect } from "react-native-svg";

import { CHART_DAYS, type MetricChart } from "@/lib/dashboard/metrics-data";
import { useThemeColors } from "@/lib/theme";

/** A few weeks alone on the line stay bars, never blocks */
const MAX_BAR_WIDTH = 16;
const MAX_RADIUS = 4;
/** The share of its step a mark fills, the rest is air */
const FILL = 0.68;
/** The base line and the air over the highest bar: the same as on the curves next to it */
const BASE_STROKE = 1;
const TOP_INSET = 7;
const RING_STROKE = 1.5;
/** The weeks before the current one: quieter, on the light and the dark card */
const PAST_OPACITY = 0.86;

type Drawable = Exclude<MetricChart, { kind: "line" }>;
type Bars = Extract<Drawable, { kind: "bars" }>["bars"];
type Answers = Extract<Drawable, { kind: "answers" }>["answers"];
type Box = { color: string; width: number; height: number };

/** A bar with a round top and a flat foot, so that it stands on the base line */
function barPath(x: number, width: number, top: number, foot: number): string {
	const radius = Math.min(MAX_RADIUS, width / 2, foot - top);
	const right = x + width;
	return [
		`M${x} ${foot}V${top + radius}`,
		`Q${x} ${top} ${x + radius} ${top}`,
		`H${right - radius}`,
		`Q${right} ${top} ${right} ${top + radius}`,
		`V${foot}Z`,
	].join("");
}

// A week with no sessions keeps its place on the timeline but draws no mark.
function WeekBars({ bars, color, width, height }: Box & { bars: Bars }) {
	const colors = useThemeColors();
	const barWidth = Math.min(MAX_BAR_WIDTH, (width / bars.length) * FILL);
	const foot = height - BASE_STROKE;
	return (
		<>
			<Line
				x1={0}
				x2={width}
				y1={height - BASE_STROKE / 2}
				y2={height - BASE_STROKE / 2}
				stroke={colors.mutedForeground}
				strokeOpacity={0.25}
				strokeWidth={BASE_STROKE}
			/>
			{bars.map((bar, index) => {
				const isCurrent = index === bars.length - 1;
				const center = bar.x * width;
				if (bar.y === 0) return null;
				const top = foot - bar.y * (foot - TOP_INSET);
				return (
					<Path
						key={bar.x}
						d={barPath(center - barWidth / 2, barWidth, top, foot)}
						fill={color}
						fillOpacity={isCurrent ? 1 : PAST_OPACITY}
					/>
				);
			})}
		</>
	);
}

// « Oui » is a full stem, « non » a ring: told apart by their shape, neither one better. Each answer
// keeps the place of its day, so a day without an answer stays empty.
function AnswerMarks(props: Box & { answers: Answers }) {
	const { answers, color, width, height } = props;
	const markWidth = Math.min(
		12,
		Math.max(RING_STROKE + 1, (width / CHART_DAYS) * FILL),
	);
	return answers.map((answer) => {
		const x = answer.x * (width - markWidth);
		return answer.yes ? (
			<Rect
				key={answer.x}
				x={x}
				y={0}
				width={markWidth}
				height={height}
				rx={markWidth / 2}
				fill={color}
			/>
		) : (
			<Circle
				key={answer.x}
				cx={x + markWidth / 2}
				cy={height - markWidth / 2}
				r={(markWidth - RING_STROKE) / 2}
				fill="none"
				stroke={color}
				strokeWidth={RING_STROKE}
			/>
		);
	});
}

/** The bars of a figure, over the whole width under it. The cell around it says it all to VoiceOver. */
export function MetricBars({
	chart,
	...box
}: Box & {
	chart: Drawable;
}) {
	return (
		// iOS can keep the previous drawing of an SVG when its size or the theme changes: a new one is mounted
		<Svg
			key={`${box.color}-${box.width}x${box.height}`}
			width={box.width}
			height={box.height}
		>
			{chart.kind === "bars" ? (
				<WeekBars bars={chart.bars} {...box} />
			) : (
				<AnswerMarks answers={chart.answers} {...box} />
			)}
		</Svg>
	);
}
