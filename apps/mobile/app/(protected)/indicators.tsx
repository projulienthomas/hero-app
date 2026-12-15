import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import {
	ArchiveRestore,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	PlusCircle,
} from "lucide-react-native";
import { Alert, Pressable, TouchableOpacity, View } from "react-native";

import { Chip } from "@/components/chip";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { shortDay } from "@/lib/pathway/explain";
import {
	activeIndicators,
	archiveChanges,
	byPosition,
	INDICATOR_TEMPLATES,
	cadenceText,
	conditionText,
	KIND_LABELS,
	moveInOrder,
	pinnedIndicators,
	windowText,
	type Indicator,
} from "@/lib/journal/indicators";
import {
	useIndicators,
	useReorderIndicators,
	useUpdateIndicator,
} from "@/lib/queries/journal";
import { usePrograms } from "@/lib/queries/programs";
import { useThemeColors } from "@/lib/theme";

// "Note de 0 à 10 · chaque semaine · Nuit", "Choix multiple · après une séance de « Jour 1 »"
function summary(
	indicator: Indicator,
	names: Parameters<typeof conditionText>[1],
) {
	return [
		indicator.kind === "scale"
			? `Note de ${indicator.min_value} à ${indicator.max_value}`
			: indicator.kind === "number" && indicator.unit
				? `Nombre (${indicator.unit})`
				: indicator.kind === "choice" && indicator.multiple
					? "Choix multiple"
					: KIND_LABELS[indicator.kind],
		indicator.cadence === "daily" ? null : cadenceText(indicator),
		conditionText(indicator, names),
		windowText(indicator, shortDay),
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
	const programsQuery = usePrograms();
	const reorder = useReorderIndicators();
	const update = useUpdateIndicator();

	const all = indicatorsQuery.data ?? [];
	// The names a condition reads: the program days, the other indicators
	const names = {
		days: (programsQuery.data ?? []).flatMap((program) => program.program_days),
		indicators: all,
	};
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
			{
				id: indicator.id,
				// An archived indicator is never among the pinned ones
				changes: archiveChanges(indicator, false, pinnedIndicators(all).length),
			},
			{
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible de désarchiver l’indicateur."),
					),
			},
		);

	return (
		<Screen
			contentContainerClassName="gap-6"
			state={{
				isLoading: indicatorsQuery.isLoading,
				error:
					!indicatorsQuery.data &&
					errorMessage(
						indicatorsQuery.error,
						"Impossible de charger les indicateurs.",
					),
				onRetry: () => indicatorsQuery.refetch(),
			}}
		>
			<Button onPress={() => router.push("/indicator-edit/new")}>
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
										pathname: "/indicator-edit/[id]",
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
								onPress={() => router.push(`/indicator-edit/${indicator.id}`)}
								accessibilityRole="button"
								accessibilityLabel={`Modifier ${indicator.name}`}
							>
								<Text className="text-base font-semibold">
									{indicator.name}
								</Text>
								<Text className="text-sm text-muted">
									{summary(indicator, names)}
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
								onPress={() => router.push(`/indicator-edit/${indicator.id}`)}
								accessibilityRole="button"
								accessibilityLabel={`Modifier ${indicator.name}`}
							>
								<Text className="text-base text-muted">{indicator.name}</Text>
								<Text className="text-sm text-muted">
									{summary(indicator, names)}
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
		</Screen>
	);
}
