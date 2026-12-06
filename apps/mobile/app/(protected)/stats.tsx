import { format } from "date-fns";
import { AlignJustifyIcon, LucideLoader2 } from "lucide-react-native";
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
	VictoryTheme,
} from "victory-native";

import { MovementPicker } from "@/components/movement-picker";
import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { Button } from "heroui-native";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	useLastLoggedMovementId,
	useMovementHistory,
} from "@/lib/queries/exercises";
import { isLibraryMovement } from "@/lib/movement-library";
import { useMovements } from "@/lib/queries/movements";
import { setsToArrays, type Movement } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

// Snap points for the exercise picker (large lists)
const SNAP_POINTS = ["50%", "90%"];

export default function Stats() {
	const themeColors = useThemeColors();
	const { width } = useWindowDimensions();
	const exerciseTypesQuery = useMovements();
	const [pickedTypeId, setPickedTypeId] = useState<string | null>(null);
	const [isPickerOpen, setIsPickerOpen] = useState(false);

	const lastLoggedQuery = useLastLoggedMovementId();

	const allExerciseTypes = exerciseTypesQuery.data ?? [];
	const isLoadingTypes =
		exerciseTypesQuery.isLoading || lastLoggedQuery.isLoading;
	// Default to the last movement logged, else the user's first movement by name (the library comes after)
	const selectedExerciseType =
		allExerciseTypes.find((type) => type.id === pickedTypeId) ??
		allExerciseTypes.find((type) => type.id === lastLoggedQuery.data) ??
		allExerciseTypes.find((type) => !isLibraryMovement(type)) ??
		allExerciseTypes[0] ??
		null;

	const historyQuery = useMovementHistory(selectedExerciseType?.id ?? null);
	const isLoading = isLoadingTypes || historyQuery.isLoading;
	// One entry per recorded exercise, sets as arrays ordered by set_order
	const exercise = (historyQuery.data ?? [])
		.filter((item) => item.sessions)
		.map((item) => ({
			date: item.sessions?.date_session as string,
			weight: setsToArrays(item.logged_sets).weights,
		}));

	const onExerciseTypeChange = (exerciseType: Movement) => {
		setPickedTypeId(exerciseType.id);
	};

	const formatXAxis = (tickFormat: string) => {
		const formattedDate = format(new Date(tickFormat), "dd/MM/yyyy");
		return formattedDate;
	};

	// A fourth series is drawn when some exercise had four sets
	const hasSet4 = exercise.some((item) => item.weight.length >= 4);

	// Prepare data for Victory charts
	const chartData = exercise.map((exerciseItem) => ({
		x: new Date(exerciseItem.date),
		y1: exerciseItem.weight[0] || 0,
		y2: exerciseItem.weight[1] || 0,
		y3: exerciseItem.weight[2] || 0,
		y4: exerciseItem.weight[3] || 0,
	}));

	// Calculate domain for Y axis
	const allWeights = exercise
		.flatMap((item) => item.weight)
		.filter((w) => w > 0);
	const minWeight = allWeights.length > 0 ? Math.min(...allWeights) : 0;
	const maxWeight = allWeights.length > 0 ? Math.max(...allWeights) : 100;
	const yDomain: [number, number] = [
		Math.floor(minWeight / 10) * 10 - 10,
		Math.ceil(maxWeight / 10) * 10 + 10,
	];

	return (
		<>
			<Screen
				width="full"
				state={{
					error:
						!!exerciseTypesQuery.error &&
						!exerciseTypesQuery.data &&
						errorMessage(
							exerciseTypesQuery.error,
							"Impossible de charger les exercices.",
						),
					onRetry: () => exerciseTypesQuery.refetch(),
				}}
			>
				{/* Exercise Type Selection */}
				<View className="mb-4">
					{isLoadingTypes ? (
						<View className="bg-default/30 rounded-lg p-4">
							<ActivityIndicator size="small" />
						</View>
					) : allExerciseTypes.length === 0 ? (
						<View className="bg-default/30 rounded-lg p-4">
							<Text className="text-muted text-center">
								Aucun exercice disponible.
							</Text>
						</View>
					) : (
						<Pressable
							onPress={() => setIsPickerOpen(true)}
							className="flex-row items-center w-full h-20 bg-default rounded-md justify-between p-4"
						>
							<Text className="text-foreground">
								{selectedExerciseType
									? selectedExerciseType.name
									: "Sélectionne un exercice"}
							</Text>
							<AlignJustifyIcon
								size={20}
								color={themeColors.foreground}
								strokeWidth={1.5}
							/>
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
						<LucideLoader2 size={32} color={themeColors.mutedForeground} />
						<Text className="mt-4 text-sm text-muted">Chargement...</Text>
					</View>
				)}

				{/* Chart */}
				{!isLoading && exercise.length > 0 && (
					<View className="bg-surface rounded-2xl p-4 mb-5">
						<Text className="text-lg font-semibold text-center mb-4 text-foreground">
							Évolution des charges (kg)
						</Text>

						<VictoryChart
							width={width - 48}
							height={300}
							theme={VictoryTheme.material}
							domainPadding={{ x: 20 }}
							padding={{ top: 40, bottom: 60, left: 60, right: 40 }}
						>
							<VictoryAxis
								tickFormat={(t) => formatXAxis(t)}
								style={{
									axis: { stroke: themeColors.border },
									grid: { stroke: themeColors.border },
									ticks: { stroke: themeColors.border },
									tickLabels: {
										fontSize: 10,
										angle: -45,
										fill: themeColors.mutedForeground,
									},
								}}
							/>
							<VictoryAxis
								dependentAxis
								domain={yDomain}
								label="Charge (kg)"
								style={{
									axis: { stroke: themeColors.border },
									grid: { stroke: themeColors.border },
									ticks: { stroke: themeColors.border },
									axisLabel: {
										padding: 35,
										fontSize: 12,
										fill: themeColors.mutedForeground,
									},
									tickLabels: {
										fontSize: 10,
										fill: themeColors.mutedForeground,
									},
								}}
							/>

							<VictoryGroup>
								<VictoryArea
									data={chartData}
									x="x"
									y="y1"
									style={{
										data: {
											fill: themeColors.chart1,
											fillOpacity: 0.3,
											stroke: themeColors.chart1,
											strokeWidth: 2,
										},
									}}
								/>
								<VictoryArea
									data={chartData}
									x="x"
									y="y2"
									style={{
										data: {
											fill: themeColors.chart2,
											fillOpacity: 0.3,
											stroke: themeColors.chart2,
											strokeWidth: 2,
										},
									}}
								/>
								<VictoryArea
									data={chartData}
									x="x"
									y="y3"
									style={{
										data: {
											fill: themeColors.chart3,
											fillOpacity: 0.3,
											stroke: themeColors.chart3,
											strokeWidth: 2,
										},
									}}
								/>
								{hasSet4 && (
									<VictoryArea
										data={chartData}
										x="x"
										y="y4"
										style={{
											data: {
												fill: themeColors.chart4,
												fillOpacity: 0.3,
												stroke: themeColors.chart4,
												strokeWidth: 2,
											},
										}}
									/>
								)}
							</VictoryGroup>

							<VictoryLegend
								x={width - 200}
								y={50}
								orientation="vertical"
								gutter={20}
								style={{
									border: { stroke: themeColors.border },
									title: { fontSize: 20 },
									labels: { fill: themeColors.foreground },
								}}
								data={[
									{ name: "Série 1", symbol: { fill: themeColors.chart1 } },
									{ name: "Série 2", symbol: { fill: themeColors.chart2 } },
									{ name: "Série 3", symbol: { fill: themeColors.chart3 } },
									...(hasSet4
										? [
												{
													name: "Série 4",
													symbol: { fill: themeColors.chart4 },
												},
											]
										: []),
								]}
							/>
						</VictoryChart>
					</View>
				)}

				{/* No Data State */}
				{exercise.length === 0 && !isLoading && !historyQuery.error && (
					<View className=" text-center">
						<Text className="text-muted">
							Aucun historique disponible sur cet exercice.
						</Text>
					</View>
				)}

				{/* Stats Summary */}
				{!isLoading && exercise.length > 0 && (
					<View className="bg-surface rounded-2xl p-4">
						<Text className="text-lg font-semibold mb-4 text-foreground">
							Résumé
						</Text>

						<View className="flex-row justify-between">
							<View className="items-center">
								<Text className="text-2xl font-bold text-foreground">
									{exercise.length}
								</Text>
								<Text className="text-sm text-muted">Séances</Text>
							</View>

							<View className="items-center">
								<Text className="text-2xl font-bold text-foreground">
									{maxWeight}
								</Text>
								<Text className="text-sm text-muted">Max (kg)</Text>
							</View>

							<View className="items-center">
								<Text className="text-2xl font-bold text-foreground">
									{minWeight}
								</Text>
								<Text className="text-sm text-muted">Min (kg)</Text>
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
				{allExerciseTypes.length === 0 ? (
					<View className="py-8 items-center">
						<Text className="text-muted text-center">
							Aucun exercice disponible
						</Text>
					</View>
				) : (
					<MovementPicker
						movements={allExerciseTypes}
						selectedId={selectedExerciseType?.id ?? null}
						onPick={(type) => {
							onExerciseTypeChange(type);
							setIsPickerOpen(false);
						}}
					/>
				)}
			</Sheet>
		</>
	);
}
