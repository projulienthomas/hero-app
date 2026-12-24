import { SegmentedControl } from "@expo/ui/community/segmented-control";
import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { Minus, TrendingDown, TrendingUp } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import {
	VictoryAxis,
	VictoryChart,
	VictoryLine,
	VictoryScatter,
} from "victory-native";

import { Fold } from "@/components/fold-row";
import { IndicatorName } from "@/components/indicator-help";
import { Screen, ScreenLoading, ScreenMessage } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	choiceDistribution,
	compareWindows,
	seriesOf,
	trendOf,
	yesDaysByWeek,
	type Point,
} from "@/lib/journal/aggregates";
import {
	addDays,
	dateOfDayKey,
	dayKeyOf,
	mondayOf,
	PERIODS,
	periodStart,
	type Period,
} from "@/lib/journal/dates";
import { byPosition, type Indicator } from "@/lib/journal/indicators";
import { formatNumber, type Entry } from "@/lib/journal/values";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import { useThemeColors, type ThemeColors } from "@/lib/theme";
import { useColorScheme } from "@/lib/useColorScheme";

const PERIOD_LABELS: Record<Period, string> = {
	"6w": "6 semaines",
	"3m": "3 mois",
	all: "Tout",
};

// Weeks listed for a yes / no indicator, the most recent first
const MAX_WEEKS = 13;
// The app's font for the axis labels (drawn by react-native-svg, which falls back to the system font
// when the face is not in the build): the face of font-normal (global.css), by its name
const CHART_FONT = "Inter-Regular";

const shortDay = (key: string) =>
	format(dateOfDayKey(key), "d MMM", { locale: fr });

// The curve of a numeric indicator: only the days that have a value are drawn
function Curve(props: {
	indicator: Indicator;
	points: Point[];
	from: string;
	today: string;
	colors: ThemeColors;
}) {
	const dimensions = useWindowDimensions();
	// Screen padding (20) and card padding (16) on both sides
	const chartWidth = dimensions.width - 72;
	const data = props.points.map((point) => ({
		x: dateOfDayKey(point.date),
		y: point.value,
	}));
	const values = props.points.map((point) => point.value);
	const low = Math.min(...values);
	const high = Math.max(...values);
	// A scale keeps its bounds; a number gets some air around its values, without going below zero when
	// none of them does
	const margin =
		high === low ? Math.max(1, Math.abs(high) * 0.1) : (high - low) * 0.15;
	const yDomain: [number, number] =
		props.indicator.kind === "scale"
			? [props.indicator.min_value ?? low, props.indicator.max_value ?? high]
			: [low >= 0 ? Math.max(0, low - margin) : low - margin, high + margin];
	// At least two days wide, so a single value still has an axis
	const start =
		props.from < props.today ? props.from : addDays(props.today, -1);
	const axis = {
		axis: { stroke: props.colors.border },
		grid: { stroke: props.colors.border, strokeDasharray: "2,4" },
		ticks: { stroke: props.colors.border },
		tickLabels: {
			fontSize: 10,
			fontFamily: CHART_FONT,
			fill: props.colors.mutedForeground,
		},
	};

	return (
		<VictoryChart
			width={chartWidth}
			height={180}
			scale={{ x: "time" }}
			domain={{
				x: [dateOfDayKey(start), dateOfDayKey(props.today)],
				y: yDomain,
			}}
			domainPadding={{ x: 8, y: 8 }}
			padding={{ top: 12, bottom: 30, left: 36, right: 16 }}
		>
			<VictoryAxis
				tickCount={4}
				tickFormat={(tick: Date | number) =>
					format(new Date(tick), "d MMM", { locale: fr })
				}
				style={{ ...axis, grid: { stroke: "transparent" } }}
			/>
			<VictoryAxis
				dependentAxis
				tickCount={5}
				tickFormat={(tick: number) => formatNumber(tick)}
				style={axis}
			/>
			{data.length > 1 && (
				<VictoryLine
					data={data}
					style={{ data: { stroke: props.colors.brand, strokeWidth: 2 } }}
				/>
			)}
			<VictoryScatter
				data={data}
				size={data.length > 45 ? 1.5 : 3}
				style={{ data: { fill: props.colors.brand } }}
			/>
		</VictoryChart>
	);
}

// The average of the last days against the days before, with an arrow colored by the indicator's
// direction (good news in green, bad news in red, grey when it has no direction)
function Comparison(props: {
	indicator: Indicator;
	points: Point[];
	today: string;
	colors: ThemeColors;
}) {
	// A weekly indicator has one value a week: four weeks against the four before
	const weekly = props.indicator.cadence === "weekly";
	const comparison = compareWindows(props.points, props.today, weekly ? 28 : 7);
	const trend = trendOf(comparison.delta, props.indicator.lower_is_better);
	const span = weekly ? "4 sem." : "7 j";
	const unit = props.indicator.unit ? ` ${props.indicator.unit}` : "";

	if (comparison.current === null) {
		return (
			<Text className="text-sm text-muted">
				Aucune valeur sur les{" "}
				{weekly ? "4 dernières semaines" : "7 derniers jours"}.
			</Text>
		);
	}

	const color =
		trend?.tone === "good"
			? props.colors.successText
			: trend?.tone === "bad"
				? props.colors.destructive
				: props.colors.mutedForeground;
	const Arrow =
		trend?.direction === "up"
			? TrendingUp
			: trend?.direction === "down"
				? TrendingDown
				: Minus;
	const delta = comparison.delta ?? 0;

	return (
		<View className="flex-row items-end justify-between gap-4">
			<View>
				<Text className="text-xs text-muted">Moyenne {span}</Text>
				<Text className="text-2xl font-semibold">
					{formatNumber(Math.round(comparison.current * 10) / 10)}
					{unit}
				</Text>
			</View>
			{trend && comparison.previous !== null ? (
				<View
					className="flex-row items-center gap-1"
					accessibilityLabel={`${
						trend.direction === "up"
							? "En hausse"
							: trend.direction === "down"
								? "En baisse"
								: "Stable"
					} par rapport aux ${span} précédents`}
				>
					<Arrow size={18} color={color} />
					<Text
						className={
							trend.tone === "good"
								? "text-sm font-medium text-success-text"
								: trend.tone === "bad"
									? "text-sm font-medium text-danger"
									: "text-sm font-medium text-muted"
						}
					>
						{trend.direction === "flat"
							? "stable"
							: `${delta > 0 ? "+" : "−"}${formatNumber(Math.round(Math.abs(delta) * 10) / 10)}`}
					</Text>
					<Text className="text-xs text-muted">
						vs {formatNumber(Math.round(comparison.previous * 10) / 10)} les{" "}
						{span} d’avant
					</Text>
				</View>
			) : (
				<Text className="text-xs text-muted">
					Pas de valeur les {span} d’avant
				</Text>
			)}
		</View>
	);
}

// A bar filled to a share of its width
function ShareBar(props: { share: number }) {
	return (
		<View className="h-2 flex-1 overflow-hidden rounded-full bg-default">
			<View
				className="h-2 rounded-full bg-accent"
				style={{ width: `${Math.round(props.share * 100)}%` }}
			/>
		</View>
	);
}

function IndicatorCard(props: {
	indicator: Indicator;
	entries: Entry[];
	/** First day of the period; null for the whole history */
	from: string | null;
	today: string;
	colors: ThemeColors;
}) {
	const indicator = props.indicator;
	const points = seriesOf(props.entries, indicator.id, props.from);
	const first = props.from ?? points[0]?.date ?? props.today;
	let body: ReactNode;

	if (indicator.kind === "choice") {
		const rows = choiceDistribution(props.entries, indicator, props.from);
		const total = rows.reduce((sum, row) => sum + row.count, 0);
		body =
			total === 0 ? null : (
				<View className="gap-2">
					{rows.map((row) => (
						<View key={row.choice} className="flex-row items-center gap-3">
							<Text className="w-24 text-sm" numberOfLines={1}>
								{row.choice}
							</Text>
							<ShareBar share={row.share} />
							<Text className="w-8 text-right text-sm text-muted">
								{row.count}
							</Text>
						</View>
					))}
					<Text className="text-xs text-muted">
						{total} valeur{total > 1 ? "s" : ""} sur la période
					</Text>
				</View>
			);
	} else if (points.length === 0) {
		body = null;
	} else if (indicator.kind === "yes_no" && indicator.cadence === "weekly") {
		const yes = points.filter((point) => point.value === 1).length;
		body = (
			<Text className="text-base">
				Oui {yes} semaine{yes > 1 ? "s" : ""} sur {points.length} renseignée
				{points.length > 1 ? "s" : ""}
			</Text>
		);
	} else if (indicator.kind === "yes_no") {
		const weeks = yesDaysByWeek(points, first, props.today)
			.reverse()
			.slice(0, MAX_WEEKS);
		body = (
			<View className="gap-2">
				{weeks.map((week) => (
					<View key={week.week} className="flex-row items-center gap-3">
						<Text className="w-24 text-sm text-muted">
							{week.week === mondayOf(props.today)
								? "Cette semaine"
								: `Sem. du ${shortDay(week.week)}`}
						</Text>
						<ShareBar share={week.yes / 7} />
						<Text className="w-24 text-right text-sm">
							{week.yes} jour{week.yes > 1 ? "s" : ""} sur 7
						</Text>
					</View>
				))}
			</View>
		);
	} else {
		body = (
			<View className="gap-2">
				<Comparison
					indicator={indicator}
					points={points}
					today={props.today}
					colors={props.colors}
				/>
				<Curve
					indicator={indicator}
					points={points}
					from={first}
					today={props.today}
					colors={props.colors}
				/>
			</View>
		);
	}

	return (
		<View className="gap-3 rounded-card bg-surface p-4">
			<View className="flex-row items-baseline justify-between gap-2">
				<IndicatorName
					indicator={indicator}
					className="text-lg font-semibold"
					suffix={indicator.unit ? ` (${indicator.unit})` : ""}
				/>
				{indicator.archived_at !== null && (
					<Text className="text-xs text-muted">archivé</Text>
				)}
			</View>
			{body ?? (
				<Text className="text-sm text-muted">
					Aucune valeur sur la période.
				</Text>
			)}
		</View>
	);
}

// The journal over time: per indicator, its curve and the trend of its average (numbers and scales),
// its yes days per week, or how often each choice was picked.
export default function JournalCharts() {
	const themeColors = useThemeColors();
	const { isDarkColorScheme } = useColorScheme();
	const [period, setPeriod] = useState<Period>("6w");
	const today = dayKeyOf(new Date());
	const from = periodStart(period, today);

	const indicatorsQuery = useIndicators();
	const entriesQuery = useIndicatorEntries(from, today);
	const entries = entriesQuery.data ?? [];
	const withValues = new Set(entries.map((entry) => entry.indicator_id));
	// An archived indicator is shown for its history, when it has some in the period
	const indicators = [...(indicatorsQuery.data ?? [])]
		.filter(
			(indicator) =>
				indicator.archived_at === null || withValues.has(indicator.id),
		)
		.sort(byPosition);
	// What was noted in the period first; the rest is only named, folded at the end
	const charted = indicators.filter((indicator) =>
		withValues.has(indicator.id),
	);
	const without = indicators.filter(
		(indicator) => !withValues.has(indicator.id),
	);

	const isLoading = indicatorsQuery.isLoading || entriesQuery.isLoading;
	const failed = !indicatorsQuery.data || !entriesQuery.data;

	return (
		// Full width: the charts are sized on the window
		<Screen width="full" contentContainerClassName="gap-4">
			<SegmentedControl
				values={PERIODS.map((option) => PERIOD_LABELS[option])}
				selectedIndex={PERIODS.indexOf(period)}
				onChange={(event) => {
					const option = PERIODS[event.nativeEvent.selectedSegmentIndex];
					if (option) setPeriod(option);
				}}
				// Follows the app's theme, which can differ from the system's
				appearance={isDarkColorScheme ? "dark" : "light"}
			/>

			{/* Under the period picker, which stays usable while a period loads */}
			{isLoading ? (
				<ScreenLoading className="py-16" />
			) : failed ? (
				<ScreenMessage
					className="py-16"
					message={errorMessage(
						indicatorsQuery.error ?? entriesQuery.error,
						"Impossible de charger les courbes.",
					)}
					isAlert
					action={{
						label: "Réessayer",
						onPress: () => {
							indicatorsQuery.refetch();
							entriesQuery.refetch();
						},
					}}
				/>
			) : indicators.length === 0 ? (
				<ScreenMessage
					className="py-16"
					message="Rien à afficher : choisis d’abord ce que tu veux noter, depuis le journal."
				/>
			) : (
				<>
					{charted.length === 0 && (
						<Text className="py-8 text-center text-muted">
							Rien de noté sur cette période.
						</Text>
					)}
					{charted.map((indicator) => (
						<IndicatorCard
							key={indicator.id}
							indicator={indicator}
							entries={entries}
							from={from}
							today={today}
							colors={themeColors}
						/>
					))}
					{without.length > 0 && (
						<View className="rounded-card bg-surface px-4">
							<Fold
								title="Pas encore noté"
								summary={`${without.length} sur cette période`}
								isFirst
							>
								<View className="gap-2">
									{without.map((indicator) => (
										<Text key={indicator.id} className="text-base text-muted">
											{indicator.name}
										</Text>
									))}
								</View>
							</Fold>
						</View>
					)}
				</>
			)}
		</Screen>
	);
}
