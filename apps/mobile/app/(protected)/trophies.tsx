import { Lock } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import TrophyIcon from "@/components/trophy-icon";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { useTrophies } from "@/lib/queries/trophies";
import type { Trophy } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { trophyName, trophyTitle } from "@/lib/trophies";
import { cn } from "@/lib/utils";

export default function Trophies() {
	const trophiesQuery = useTrophies();
	const [selected, setSelected] = useState<Trophy | null>(null);
	const themeColors = useThemeColors();

	const trophies = trophiesQuery.data ?? [];
	const grouped = trophies.reduce((acc: Record<string, Trophy[]>, t) => {
		const key = t.movement?.name ?? "Autres";
		if (!acc[key]) acc[key] = [];
		acc[key].push(t);
		return acc;
	}, {});

	return (
		<>
			<Screen
				state={{
					isLoading: trophiesQuery.isLoading,
					error:
						!!trophiesQuery.error &&
						!trophiesQuery.data &&
						errorMessage(
							trophiesQuery.error,
							"Impossible de charger les trophées.",
						),
					onRetry: () => trophiesQuery.refetch(),
					empty: trophies.length === 0 && {
						message:
							"Aucun trophée pour l’instant. Ils se débloquent sur tes exercices clés.",
					},
				}}
			>
				{Object.keys(grouped).map((groupName) => {
					const list = grouped[groupName];
					const achievedCount = list.filter((t) => t.achieved).length;
					const totalCount = list.length;
					return (
						<View key={groupName} className="mb-6">
							<Text className="mb-2 text-lg font-medium">
								{groupName}{" "}
								<Text className="text-muted">
									({achievedCount}/{totalCount})
								</Text>
							</Text>
							<View className="flex-row flex-wrap">
								{list.map((trophy) => (
									<Pressable
										key={trophy.id}
										onPress={() => setSelected(trophy)}
										className="w-1/2 p-2"
										accessibilityRole="button"
										accessibilityLabel={
											trophy.achieved
												? `${trophyTitle(trophy.trophy_type)}, obtenu${
														trophy.awarded_at
															? ` le ${new Date(trophy.awarded_at).toLocaleDateString("fr-FR")}`
															: ""
													}`
												: `Trophée verrouillé, ${trophy.reps_goal} reps minimum`
										}
									>
										{/* A locked trophy shows its lock and a muted title, at full opacity so its text stays
										    readable */}
										<View className="items-center rounded-card bg-surface p-3">
											{/* Placeholder icon for grid view */}
											<View
												className={cn(
													"h-16 w-16 items-center justify-center rounded-full",
													trophy.achieved ? "bg-default" : "bg-default/50",
												)}
											>
												{trophy.achieved ? (
													<Text className="text-2xl">🏆</Text>
												) : (
													<Lock size={24} color={themeColors.mutedForeground} />
												)}
											</View>
											<Text
												className={cn(
													"mt-2 text-center text-base font-semibold",
													!trophy.achieved && "text-muted",
												)}
											>
												{trophy.achieved
													? trophyTitle(trophy.trophy_type)
													: "???"}
											</Text>
											{trophy.achieved ? (
												<Text className="text-xs text-muted">
													Obtenu le{" "}
													{trophy.awarded_at
														? new Date(trophy.awarded_at).toLocaleDateString(
																"fr-FR",
															)
														: ""}
												</Text>
											) : (
												<View className="mt-1 flex-row items-center gap-1">
													<Lock size={14} color={themeColors.mutedForeground} />
													<Text className="text-xs text-muted">
														{trophy.reps_goal} reps min
													</Text>
												</View>
											)}
										</View>
									</Pressable>
								))}
							</View>
						</View>
					);
				})}
			</Screen>

			{/* Trophy details */}
			<Sheet
				isOpen={selected !== null}
				onClose={() => setSelected(null)}
				contentContainerStyle={{ padding: 24, paddingBottom: 24, flexGrow: 1 }}
			>
				{selected && (
					<>
						{selected.achieved ? (
							<View className="items-center">
								{/* Full SVG trophy only visible in bottom sheet */}
								<TrophyIcon
									level={selected.level}
									achieved={selected.achieved}
								/>
								<Text className="mt-3 text-center text-2xl font-semibold">
									{selected.reward_text ?? trophyTitle(selected.trophy_type)}
								</Text>
								<Text className="mt-2 text-center text-muted">
									Tu as obtenu le {trophyName(selected.trophy_type)} pour
									l’exercice {selected.movement?.name} avec {selected.reps_user}{" "}
									reps.
								</Text>
								<View className="mt-4 flex-row items-center gap-2 rounded-lg border border-border bg-default/50 px-3 py-2">
									<Lock size={16} color={themeColors.mutedForeground} />
									<View className="flex-1">
										<Text className="text-xs text-muted">
											{selected.description}
										</Text>
										<Text className="text-xs text-muted">
											{selected.reps_goal} reps min requises
										</Text>
									</View>
								</View>
							</View>
						) : (
							<View className="items-center py-8">
								<View className="mb-6 h-24 w-24 items-center justify-center rounded-full bg-default">
									<Lock size={48} color={themeColors.mutedForeground} />
								</View>
								<Text className="mb-2 text-center text-xl font-semibold">
									Trophée verrouillé
								</Text>
								<Text className="mb-4 text-center text-base text-muted">
									{selected.description}
								</Text>
								<View className="mt-2 rounded-lg border border-border bg-surface px-4 py-3">
									<Text className="text-center text-sm font-medium">
										Objectif requis
									</Text>
									<Text className="mt-1 text-center text-lg font-semibold text-foreground">
										{selected.reps_goal} reps
									</Text>
									<Text className="mt-1 text-center text-xs text-muted">
										pour l’exercice {selected.movement?.name}
									</Text>
								</View>
							</View>
						)}
					</>
				)}
			</Sheet>
		</>
	);
}
