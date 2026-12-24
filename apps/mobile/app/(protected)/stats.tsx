import { format } from "date-fns";
import { Stack } from "expo-router";
import { ChevronsUpDown } from "lucide-react-native";
import React, { useState } from "react";
import {
	ActivityIndicator,
	Pressable,
	useWindowDimensions,
	View,
} from "react-native";
import {
	VictoryArea,
	VictoryAxis,
	VictoryChart,
	VictoryGroup,
	VictoryLegend,
	VictoryScatter,
	VictoryTheme,
} from "victory-native";

import { MovementPicker } from "@/components/movement-picker";
import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	useLastLoggedMovementId,
	useMovementHistory,
} from "@/lib/queries/exercises";
import { formatNumber } from "@/lib/journal/values";
import { isLibraryMovement } from "@/lib/movement-library";
import { movementStats, yDomain, type StatsMetric } from "@/lib/movement-stats";
import { useMovements } from "@/lib/queries/movements";
import { setsToArrays, type Movement } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

// Snap points for the exercise picker (large lists)
const SNAP_POINTS = ["50%", "90%"];

// One series per set, as many as the chart has colors
const MAX_SERIES = 4;

// The app's font for the chart's labels (drawn by react-native-svg, which falls back to the system
// font when the face is not in the build): the face of font-normal (global.css), by its name
const CHART_FONT = "Inter-Regular";

const METRIC_TEXT: Record<
	StatsMetric,
	{ title: string; axis: string; unit: string }
> = {
	load: {
		title: "Évolution des charges (kg)",
		axis: "Charge (kg)",
		unit: "kg",
	},
	reps: {
		title: "Évolution des répétitions",
		axis: "Répétitions",
		unit: "reps",
	},
	seconds: { title: "Évolution des durées (s)", axis: "Durée (s)", unit: "s" },
};

export default function Stats() {
	const themeColors = useThemeColors();
	const { width } = useWindowDimensions();
	const movementsQuery = useMovements();
	const [pickedTypeId, setPickedTypeId] = useState<string | null>(null);
	const [isPickerOpen, setIsPickerOpen] = useState(false);

	const lastLoggedQuery = useLastLoggedMovementId();

	const allMovements = movementsQuery.data ?? [];
	const isLoadingTypes = movementsQuery.isLoading || lastLoggedQuery.isLoading;
	// Default to the last movement logged, else the user's first movement by name (the library comes after)
	const selectedMovement =
		allMovements.find((type) => type.id === pickedTypeId) ??
		allMovements.find((type) => type.id === lastLoggedQuery.data) ??
		allMovements.find((type) => !isLibraryMovement(type)) ??
		allMovements[0] ??
		null;

	const historyQuery = useMovementHistory(selectedMovement?.id ?? null);
	const isLoading = isLoadingTypes || historyQuery.isLoading;
	// One point per logged exercise with a set done, in the order of the sessions
	const stats = movementStats(
		(historyQuery.data ?? []).flatMap((item) => {
			if (!item.sessions) return [];
			const { reps, weights } = setsToArrays(item.logged_sets);
			return [
				{
					sessionId: item.sessions.id,
					date: item.sessions.date_session,
					sets: reps.map((count, i) => ({ count, weight: weights[i] })),
				},
			];
		}),
		selectedMovement?.measure ?? "reps",
	);
	const text = METRIC_TEXT[stats.metric];
	const seriesColors = [
		themeColors.chart1,
		themeColors.chart2,
		themeColors.chart3,
		themeColors.chart4,
	];
	// Each set is its own series, drawn only where the performance had it
	const series = Array.from(
		{ length: Math.min(stats.setCount, MAX_SERIES) },
		(_, i) => ({
			name: `Série ${i + 1}`,
			color: seriesColors[i],
			data: stats.points
				.filter((point) => point.values[i] !== undefined)
				.map((point) => ({ x: new Date(point.date), y: point.values[i] })),
		}),
	);

	const onMovementChange = (movement: Movement) => {
		setPickedTypeId(movement.id);
	};

	const formatXAxis = (tick: Date) => format(new Date(tick), "dd/MM/yy");
	// Few days: one tick per day of a session, not the same day repeated
	const sessionDays = [
		...new Map(
			stats.points.map((point) => {
				const date = new Date(point.date);
				return [format(date, "yyyy-MM-dd"), date] as const;
			}),
		).values(),
	];
	const xTicks = sessionDays.length <= 5 ? sessionDays : undefined;

	// The Y axis starts at zero or a round value under the lowest point
	const yAxisDomain = yDomain(stats);

	return (
		<>
			<Stack.Screen options={{ headerTitle: "Exercice par exercice" }} />
			<Screen
				width="full"
				state={{
					error:
						!!movementsQuery.error &&
						!movementsQuery.data &&
						errorMessage(
							movementsQuery.error,
							"Impossible de charger les exercices.",
						),
					onRetry: () => movementsQuery.refetch(),
				}}
			>
				{/* Exercise Type Selection */}
				<View className="mb-4">
					{isLoadingTypes ? (
						<View className="bg-default/30 rounded-lg p-4">
							<ActivityIndicator size="small" />
						</View>
					) : allMovements.length === 0 ? (
						<View className="bg-default/30 rounded-lg p-4">
							<Text className="text-muted text-center">
								Aucun exercice disponible.
							</Text>
						</View>
					) : (
						<Pressable
							onPress={() => setIsPickerOpen(true)}
							accessibilityRole="button"
							accessibilityHint="Choisir un autre exercice"
							className="min-h-14 flex-row items-center justify-between gap-3 rounded-card bg-surface p-4 active:opacity-70"
						>
							<Text className="flex-1 text-base font-semibold">
								{selectedMovement
									? selectedMovement.name
									: "Sélectionne un exercice"}
							</Text>
							<ChevronsUpDown size={18} color={themeColors.mutedForeground} />
						</Pressable>
					)}
				</View>

				{/* The history failed to load: shown instead of « Aucun historique » */}
				{historyQuery.error && !historyQuery.data && (
					<View className="items-center gap-3 py-8">
						<Text className="text-center text-muted" accessibilityRole="alert">
							{errorMessage(
								historyQuery.error,
								"Impossible de charger l’historique.",
							)}
						</Text>
						<Button variant="secondary" onPress={() => historyQuery.refetch()}>
							<Button.Label>Réessayer</Button.Label>
						</Button>
					</View>
				)}

				{/* Loading State */}
				{isLoading && (
					<View className="flex-1 items-center justify-center py-20">
						<ActivityIndicator size="large" />
					</View>
				)}

				{/* Chart */}
				{!isLoading && stats.points.length > 0 && (
					<View className="bg-surface rounded-card p-4 mb-5">
						<Text className="text-lg font-semibold text-center mb-4 text-foreground">
							{text.title}
						</Text>

						<VictoryChart
							// Screen padding (20) and card padding (16) on both sides
							width={width - 72}
							height={300}
							theme={VictoryTheme.material}
							domainPadding={{ x: 20 }}
							padding={{ top: 40, bottom: 60, left: 60, right: 40 }}
						>
							<VictoryAxis
								tickValues={xTicks}
								tickFormat={(t) => formatXAxis(t)}
								style={{
									axis: { stroke: themeColors.border },
									grid: { stroke: themeColors.border },
									ticks: { stroke: themeColors.border },
									tickLabels: {
										fontSize: 10,
										fontFamily: CHART_FONT,
										angle: -45,
										fill: themeColors.mutedForeground,
									},
								}}
							/>
							<VictoryAxis
								dependentAxis
								domain={yAxisDomain}
								label={text.axis}
								tickFormat={(t: number) => formatNumber(t)}
								style={{
									axis: { stroke: themeColors.border },
									grid: { stroke: themeColors.border },
									ticks: { stroke: themeColors.border },
									axisLabel: {
										padding: 35,
										fontSize: 12,
										fontFamily: CHART_FONT,
										fill: themeColors.mutedForeground,
									},
									tickLabels: {
										fontSize: 10,
										fontFamily: CHART_FONT,
										fill: themeColors.mutedForeground,
									},
								}}
							/>

							<VictoryGroup>
								{series.map((serie) => (
									<VictoryArea
										key={`area-${serie.name}`}
										data={serie.data}
										style={{
											data: {
												fill: serie.color,
												fillOpacity: 0.3,
												stroke: serie.color,
												strokeWidth: 2,
											},
										}}
									/>
								))}
								{/* A point per session, so a single session still shows */}
								{series.map((serie) => (
									<VictoryScatter
										key={`points-${serie.name}`}
										data={serie.data}
										size={3}
										style={{ data: { fill: serie.color } }}
									/>
								))}
							</VictoryGroup>

							<VictoryLegend
								x={60}
								y={0}
								orientation="horizontal"
								gutter={16}
								style={{
									labels: {
										fill: themeColors.foreground,
										fontSize: 11,
										fontFamily: CHART_FONT,
									},
								}}
								data={series.map((serie) => ({
									name: serie.name,
									symbol: { fill: serie.color },
								}))}
							/>
						</VictoryChart>
					</View>
				)}

				{/* No Data State */}
				{stats.points.length === 0 && !isLoading && !historyQuery.error && (
					<View className=" text-center">
						<Text className="text-muted">
							Tu n’as pas encore fait cet exercice.
						</Text>
					</View>
				)}

				{/* Stats Summary */}
				{!isLoading && stats.points.length > 0 && (
					<View className="bg-surface rounded-card p-4">
						<Text className="text-lg font-semibold mb-4 text-foreground">
							Résumé
						</Text>

						<View className="flex-row justify-between">
							<View className="items-center">
								<Text className="text-2xl font-semibold text-foreground">
									{stats.sessions}
								</Text>
								<Text className="text-sm text-muted">
									{stats.sessions > 1 ? "Séances" : "Séance"}
								</Text>
							</View>

							<View className="items-center">
								<Text className="text-2xl font-semibold text-foreground">
									{stats.max !== null ? formatNumber(stats.max) : "–"}
								</Text>
								<Text className="text-sm text-muted">Max ({text.unit})</Text>
							</View>

							<View className="items-center">
								<Text className="text-2xl font-semibold text-foreground">
									{stats.min !== null ? formatNumber(stats.min) : "–"}
								</Text>
								<Text className="text-sm text-muted">Min ({text.unit})</Text>
							</View>
						</View>
					</View>
				)}
			</Screen>

			{/* Exercise picker, opened at 90% for the most scrolling space */}
			<Sheet
				isOpen={isPickerOpen}
				onClose={() => setIsPickerOpen(false)}
				snapPoints={SNAP_POINTS}
				openAt={1}
				contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 100 }}
			>
				{allMovements.length === 0 ? (
					<View className="py-8 items-center">
						<Text className="text-muted text-center">
							Aucun exercice disponible
						</Text>
					</View>
				) : (
					<MovementPicker
						movements={allMovements}
						selectedId={selectedMovement?.id ?? null}
						onPick={(type) => {
							onMovementChange(type);
							setIsPickerOpen(false);
						}}
					/>
				)}
			</Sheet>
		</>
	);
}
