import { Stack, useRouter } from "expo-router";
import {
	ArchiveRestore,
	ChevronDown,
	ChevronRight,
	ChevronUp,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View, type ViewProps } from "react-native";

import { Chip } from "@/components/chip";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

// "Note de 0 à 10 · chaque semaine · Nuit", "Choix multiple · après une séance de « Jour 1 »"
function summary(
	indicator: Indicator,
	names: Parameters<typeof conditionText>[1],
) {
	const condition = conditionText(indicator, names);
	const group = indicator.group_name;
	return [
		indicator.kind === "scale"
			? `Note de ${indicator.min_value} à ${indicator.max_value}`
			: indicator.kind === "number" && indicator.unit
				? `Nombre (${indicator.unit})`
				: indicator.kind === "choice" && indicator.multiple
					? "Choix multiple"
					: KIND_LABELS[indicator.kind],
		indicator.cadence === "daily" ? null : cadenceText(indicator),
		condition,
		windowText(indicator, shortDay),
		// A group named after the condition would say it twice
		condition && group && condition.endsWith(group.toLowerCase())
			? null
			: group,
	]
		.filter(Boolean)
		.join(" · ");
}

// One line of a card, the name over what it says; the end of the line is the caller's
function IndicatorRow(props: {
	name: string;
	detail: string;
	isFirst: boolean;
	isMuted?: boolean;
	/** null while the order is being changed */
	onPress: (() => void) | null;
	children?: ViewProps["children"];
}) {
	return (
		<View
			className={cn(
				"min-h-14 flex-row items-center gap-2",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Pressable
				className="flex-1 gap-0.5 py-3 active:opacity-70"
				onPress={props.onPress ?? undefined}
				disabled={props.onPress === null}
				accessibilityRole={props.onPress ? "button" : undefined}
				accessibilityHint={props.onPress ? "Modifie la question" : undefined}
			>
				<Text className={cn("text-base", props.isMuted && "text-muted")}>
					{props.name}
				</Text>
				<Text className="text-sm text-muted">{props.detail}</Text>
			</Pressable>
			{props.children}
		</View>
	);
}

// What the user notes: a tap to edit a question, « Changer l’ordre » to move them, and the archived
// ones, kept for their history.
export default function Indicators() {
	const router = useRouter();
	const themeColors = useThemeColors();
	const indicatorsQuery = useIndicators();
	const programsQuery = usePrograms();
	const reorder = useReorderIndicators();
	const update = useUpdateIndicator();
	const [isOrdering, setIsOrdering] = useState(false);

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
					errorMessage(error, "Impossible de déplacer cette question."),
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
						errorMessage(error, "Impossible de remettre cette question."),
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
						"Impossible de charger tes questions.",
					),
				onRetry: () => indicatorsQuery.refetch(),
			}}
		>
			<Stack.Screen options={{ headerTitle: "Ce que je note" }} />
			<Button onPress={() => router.push("/indicator-edit/new")}>
				<Button.Label>Ajouter une question</Button.Label>
			</Button>

			<View className="gap-2">
				<View className="flex-row items-center justify-between gap-3 px-1">
					<Text className="shrink text-sm text-muted">
						{active.length === 0
							? "Rien à noter pour le moment."
							: isOrdering
								? "Dans l’ordre où le journal les demande"
								: "Touche une question pour la modifier"}
					</Text>
					{active.length > 1 && (
						<Pressable
							onPress={() => setIsOrdering(!isOrdering)}
							accessibilityRole="button"
							hitSlop={12}
							className="active:opacity-70"
						>
							<Text className="text-sm font-medium text-accent">
								{isOrdering ? "Terminer" : "Changer l’ordre"}
							</Text>
						</Pressable>
					)}
				</View>
				{active.length > 0 && (
					<View className="rounded-card bg-surface px-4">
						{active.map((indicator, index) => (
							<IndicatorRow
								key={indicator.id}
								name={indicator.name}
								detail={summary(indicator, names)}
								isFirst={index === 0}
								onPress={
									isOrdering
										? null
										: () => router.push(`/indicator-edit/${indicator.id}`)
								}
							>
								{isOrdering ? (
									([-1, 1] as const).map((offset) => {
										const isOff =
											offset === -1 ? index === 0 : index === active.length - 1;
										const Icon = offset === -1 ? ChevronUp : ChevronDown;
										return (
											<Pressable
												key={offset}
												disabled={isOff}
												onPress={() => move(indicator.id, offset)}
												accessibilityRole="button"
												accessibilityLabel={`${offset === -1 ? "Monter" : "Descendre"} ${indicator.name}`}
												accessibilityState={{ disabled: isOff }}
												className="h-11 w-11 items-center justify-center rounded-lg bg-default active:opacity-70 disabled:opacity-40"
											>
												<Icon size={18} color={themeColors.foreground} />
											</Pressable>
										);
									})
								) : (
									<ChevronRight size={16} color={themeColors.mutedForeground} />
								)}
							</IndicatorRow>
						))}
					</View>
				)}
			</View>

			{templates.length > 0 && (
				<View className="gap-2">
					<Text className="px-1 text-sm text-muted">Idées à ajouter</Text>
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

			{archived.length > 0 && (
				<View className="gap-2">
					<Text className="px-1 text-sm text-muted">
						Archivées : plus demandées, leur historique est gardé.
					</Text>
					<View className="rounded-card bg-surface px-4">
						{archived.map((indicator, index) => (
							<IndicatorRow
								key={indicator.id}
								name={indicator.name}
								detail={summary(indicator, names)}
								isFirst={index === 0}
								isMuted
								onPress={() => router.push(`/indicator-edit/${indicator.id}`)}
							>
								<Button
									size="sm"
									variant="secondary"
									isDisabled={update.isPending}
									accessibilityLabel={`Remettre ${indicator.name} dans le journal`}
									onPress={() => restore(indicator)}
								>
									<Button.Icon icon={ArchiveRestore} />
									<Button.Label>Remettre</Button.Label>
								</Button>
							</IndicatorRow>
						))}
					</View>
				</View>
			)}
		</Screen>
	);
}
