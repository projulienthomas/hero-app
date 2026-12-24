import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Text } from "@/components/ui/text";
import {
	homeMetrics,
	type Metric,
	type MetricsSource,
} from "@/lib/dashboard/metrics-data";
import { useThemeColors, type ThemeColors } from "@/lib/theme";

import { MetricBars } from "./metric-bars";
import { MetricLine } from "./metric-line";
import { GlassCard } from "./surfaces";

const CHART_HEIGHT = 46;
/** The longest legend, « Sem. 28 sept. » and « 8 sem. », at the standard text size */
const LEGEND_WIDTH = 126;
/** Around the two cells: the margins of the screen, the edge of the card, the padding of each cell */
const CELLS_INSET = 2 * 20 + 2 + 4 * 16;

/** The hue tells the series apart, never good from bad: the chart color close to the danger red is left out */
const SESSIONS_COLOR = "chart5";
const INDICATOR_COLORS = [
	"chart1",
	"chart2",
	"chart3",
	SESSIONS_COLOR,
] as const;

/** Without sessions a fourth indicator can come, and takes their color */
function colorOf(metric: Metric, index: number, colors: ThemeColors): string {
	return colors[
		metric.target === "sessions"
			? SESSIONS_COLOR
			: INDICATOR_COLORS[index % INDICATOR_COLORS.length]
	];
}

type CellText = {
	label: string;
	unit: string | null;
	/** Under the chart: the fact on the left, the period drawn on the right */
	fact: string;
	period: string;
};

const shortWeeks = (text: string) =>
	text.replace(/^Semaine du /, "Sem. ").replace(/ semaines?$/, " sem.");

/** The words of a cell, abbreviated to hold on one line in half the card */
function cellText(metric: Metric, isWide: boolean): CellText {
	const text: CellText =
		metric.target === "sessions" && metric.chart.kind === "bars"
			? {
					label: "Séances",
					unit:
						isWide || metric.value.length < 3 ? "cette semaine" : "cette sem.",
					// The first week has no total yet: it only says since when
					fact: metric.span || metric.when,
					period: metric.span ? `${metric.chart.bars.length} semaines` : "",
				}
			: {
					label: metric.label,
					unit: metric.unit,
					fact: metric.when,
					period: metric.span,
				};
	return isWide
		? text
		: { ...text, fact: shortWeeks(text.fact), period: shortWeeks(text.period) };
}

// The chart over the whole width of its cell, measured. Its height is held from the start: nothing moves
// when it appears.
function CellChart(props: { chart: Metric["chart"]; color: string }) {
	const [width, setWidth] = useState(0);
	const { chart, color } = props;
	const box = { color, width, height: CHART_HEIGHT };
	return (
		<View
			style={{ height: CHART_HEIGHT }}
			onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
		>
			{width === 0 ? null : chart.kind === "line" ? (
				<MetricLine runs={chart.runs} {...box} />
			) : (
				<MetricBars chart={chart} {...box} />
			)}
		</View>
	);
}

// One figure: its name, the latest value with its unit, its chart, then when it was noted and the period
// drawn. In half the card each text holds on one line, so that the cells of a row stay aligned; VoiceOver
// says it all, and the tap opens the detail.
function MetricCell(props: { metric: Metric; color: string; isWide: boolean }) {
	const router = useRouter();
	const { metric, isWide } = props;
	const isJournal = metric.target === "journal";
	const text = cellText(metric, isWide);
	const lines = isWide ? undefined : 1;
	return (
		<Pressable
			onPress={() =>
				isJournal
					? router.push("/journal-charts")
					: router.push("/sessions")
			}
			accessibilityRole="button"
			accessibilityLabel={metric.spoken}
			accessibilityHint={
				isJournal ? "Ouvre les courbes du journal" : "Ouvre tes séances"
			}
			className="flex-1 p-4 active:opacity-70"
		>
			<Text className="text-sm text-muted" numberOfLines={lines}>
				{text.label}
			</Text>
			<Text
				className="mt-0.5 text-3xl font-semibold"
				style={{ fontVariant: ["tabular-nums"] }}
				numberOfLines={lines}
			>
				{metric.value}
				{text.unit ? (
					<Text className="text-sm text-muted"> {text.unit}</Text>
				) : null}
			</Text>
			<View className="mb-1.5 mt-2">
				<CellChart chart={metric.chart} color={props.color} />
			</View>
			<View
				className={
					isWide
						? "flex-row flex-wrap justify-between gap-x-2"
						: "flex-row justify-between gap-1.5"
				}
			>
				<Text className="shrink text-xs text-muted" numberOfLines={lines}>
					{text.fact}
				</Text>
				{text.period ? (
					<Text className="text-xs text-muted" numberOfLines={lines}>
						{text.period}
					</Text>
				) : null}
			</View>
		</Pressable>
	);
}

/**
 * Up to four figures of the journal and the sessions, two per line, from what the home screen already
 * read. A tap opens the existing curves or the sessions; nothing is entered here. Hidden when nothing was
 * noted or done lately. With large text or a narrow window, one figure per line.
 */
export function DashboardMetrics(props: { home: MetricsSource }) {
	const { width, fontScale } = useWindowDimensions();
	const colors = useThemeColors();
	const cells = homeMetrics(props.home).map((metric, index) => ({
		metric,
		color: colorOf(metric, index, colors),
	}));
	const fitsHalf = (width - CELLS_INSET) / 2 >= LEGEND_WIDTH * fontScale;
	const columns = fitsHalf ? 2 : 1;
	const rows: (typeof cells)[] = [];
	for (let start = 0; start < cells.length; start += columns) {
		rows.push(cells.slice(start, start + columns));
	}

	if (rows.length === 0) return null;
	return (
		<GlassCard>
			{rows.map((row, index) => (
				<View key={row[0].metric.id}>
					{index > 0 && <View className="mx-4 h-px bg-separator" />}
					<View className="flex-row">
						{row.map(({ metric, color }) => (
							<MetricCell
								key={metric.id}
								metric={metric}
								color={color}
								isWide={row.length === 1}
							/>
						))}
						{/* Over the row, not in it: both cells keep exactly the same width */}
						{row.length === 2 && (
							<View
								pointerEvents="none"
								className="absolute bottom-4 left-1/2 top-4 w-px bg-separator"
							/>
						)}
					</View>
				</View>
			))}
		</GlassCard>
	);
}
