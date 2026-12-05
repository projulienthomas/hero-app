import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import {
	ArchiveRestore,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	PlusCircle,
} from "lucide-react-native";
import {
	ActivityIndicator,
	Alert,
	Pressable,
	ScrollView,
	TouchableOpacity,
	View,
} from "react-native";

import { Chip } from "@/components/chip";
import { SafeAreaView } from "@/components/safe-area-view";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	activeIndicators,
	byPosition,
	INDICATOR_TEMPLATES,
	KIND_LABELS,
	moveInOrder,
	type Indicator,
} from "@/lib/journal/indicators";
import {
	useIndicators,
	useReorderIndicators,
	useUpdateIndicator,
} from "@/lib/queries/journal";
import { useThemeColors } from "@/lib/theme";

// "Note de 0 à 10 · chaque semaine · Nuit"
function summary(indicator: Indicator) {
	return [
		indicator.kind === "scale"
			? `Note de ${indicator.min_value} à ${indicator.max_value}`
			: indicator.kind === "number" && indicator.unit
				? `Nombre (${indicator.unit})`
				: KIND_LABELS[indicator.kind],
		indicator.cadence === "weekly" ? "chaque semaine" : null,
		indicator.group_name,
	]
		.filter(Boolean)
		.join(" · ");
}

// The user's indicators: their order in the journal, a tap to edit one, and the archived ones, kept
// for their history.
export default function Indicators() {
	const router = useRouter();
	const themeColors = useThemeColors();
	const indicatorsQuery = useIndicators();
	const reorder = useReorderIndicators();
	const update = useUpdateIndicator();

	const all = indicatorsQuery.data ?? [];
	const active = activeIndicators(all);
	const archived = all
		.filter((indicator) => indicator.archived_at !== null)
		.sort(byPosition);
	// Models not used yet
	const templates = INDICATOR_TEMPLATES.filter(
		(template) =>
			!all.some(
				(indicator) =>
					indicator.name.toLowerCase() === template.name.toLowerCase(),
			),
	);

	const move = (id: string, offset: -1 | 1) => {
		const ids = moveInOrder(
			active.map((indicator) => indicator.id),
			id,
			offset,
		);
		if (!ids) return;
		// Archived indicators keep their place after the active ones
		reorder.mutate([...ids, ...archived.map((indicator) => indicator.id)], {
			onError: (error) =>
				Alert.alert(
					"Erreur",
					errorMessage(error, "Impossible de déplacer l’indicateur."),
				),
		});
	};

	const restore = (indicator: Indicator) =>
		update.mutate(
			{ id: indicator.id, changes: { archived_at: null } },
			{
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible de désarchiver l’indicateur."),
					),
			},
		);

	if (indicatorsQuery.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<ActivityIndicator size="large" />
			</View>
		);
	}
	if (!indicatorsQuery.data) {
		return (
			<View className="flex-1 items-center justify-center gap-4 bg-background p-6">
				<Text className="text-center text-muted">
					{errorMessage(
						indicatorsQuery.error,
						"Impossible de charger les indicateurs.",
					)}
				</Text>
				<Button variant="secondary" onPress={() => indicatorsQuery.refetch()}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	}

	return (
		<SafeAreaView className="flex-1 bg-background" edges={["bottom"]}>
			<ScrollView
				className="flex-1"
				contentContainerClassName="gap-6 p-4 pb-16"
			>
				<Button onPress={() => router.push("/indicator/new")}>
					<PlusCircle size={18} color={themeColors.accentForeground} />
					<Button.Label>Ajouter un indicateur</Button.Label>
				</Button>

				{templates.length > 0 && (
					<View className="gap-2">
						<Text className="text-sm text-muted">Partir d’un modèle</Text>
						<View className="flex-row flex-wrap gap-2">
							{templates.map((template) => (
								<Chip
									key={template.name}
									label={template.name}
									isSelected={false}
									onPress={() =>
										router.push({
											pathname: "/indicator/[id]",
											params: { id: "new", template: template.name },
										})
									}
								/>
							))}
						</View>
					</View>
				)}

				<View className="gap-3">
					<Text className="text-lg font-semibold">Dans le journal</Text>
					{active.length === 0 ? (
						<View className="items-center rounded-lg bg-default/30 p-6">
							<Text className="text-center text-muted">
								Aucun indicateur pour le moment.
							</Text>
						</View>
					) : (
						active.map((indicator, index) => (
							<View
								key={indicator.id}
								className="flex-row items-center gap-2 rounded-xl border border-border bg-surface p-3"
							>
								<Pressable
									className="flex-1"
									onPress={() => router.push(`/indicator/${indicator.id}`)}
									accessibilityRole="button"
									accessibilityLabel={`Modifier ${indicator.name}`}
								>
									<Text className="text-base font-semibold">
										{indicator.name}
									</Text>
									<Text className="text-sm text-muted">
										{summary(indicator)}
									</Text>
								</Pressable>
								<TouchableOpacity
									disabled={index === 0}
									onPress={() => move(indicator.id, -1)}
									accessibilityRole="button"
									accessibilityLabel={`Monter ${indicator.name}`}
									className={`rounded-lg p-2 ${index === 0 ? "bg-default/30" : "bg-default/50"}`}
								>
									<ChevronUp
										size={16}
										color={
											index === 0
												? themeColors.mutedForeground
												: themeColors.foreground
										}
									/>
								</TouchableOpacity>
								<TouchableOpacity
									disabled={index === active.length - 1}
									onPress={() => move(indicator.id, 1)}
									accessibilityRole="button"
									accessibilityLabel={`Descendre ${indicator.name}`}
									className={`rounded-lg p-2 ${
										index === active.length - 1
											? "bg-default/30"
											: "bg-default/50"
									}`}
								>
									<ChevronDown
										size={16}
										color={
											index === active.length - 1
												? themeColors.mutedForeground
												: themeColors.foreground
										}
									/>
								</TouchableOpacity>
								<ChevronRight size={18} color={themeColors.mutedForeground} />
							</View>
						))
					)}
				</View>

				{archived.length > 0 && (
					<View className="gap-3">
						<View>
							<Text className="text-lg font-semibold">Archivés</Text>
							<Text className="text-sm text-muted">
								Ils ne sont plus saisis ; leur historique reste dans les courbes
								et l’export.
							</Text>
						</View>
						{archived.map((indicator) => (
							<View
								key={indicator.id}
								className="flex-row items-center gap-2 rounded-xl border border-border p-3"
							>
								<Pressable
									className="flex-1"
									onPress={() => router.push(`/indicator/${indicator.id}`)}
									accessibilityRole="button"
									accessibilityLabel={`Modifier ${indicator.name}`}
								>
									<Text className="text-base text-muted">{indicator.name}</Text>
									<Text className="text-sm text-muted">
										{summary(indicator)}
									</Text>
								</Pressable>
								<Button
									size="sm"
									variant="secondary"
									isDisabled={update.isPending}
									onPress={() => restore(indicator)}
								>
									<ArchiveRestore size={14} color={themeColors.foreground} />
									<Button.Label>Désarchiver</Button.Label>
								</Button>
							</View>
						))}
					</View>
				)}
			</ScrollView>
		</SafeAreaView>
	);
}
