import { Host, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input } from "heroui-native";
import { Archive, ArchiveRestore, Minus, Plus } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { Chip } from "@/components/chip";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { isSameForm } from "@/lib/form";
import {
	archiveChanges,
	draftFromIndicator,
	emptyDraft,
	GROUP_MAX_LENGTH,
	INDICATOR_TEMPLATES,
	KIND_LABELS,
	MAX_CHOICES,
	MAX_PINNED,
	NAME_MAX_LENGTH,
	pinnedIndicators,
	UNIT_MAX_LENGTH,
	validateDraft,
	type DraftField,
	type IndicatorCadence,
	type IndicatorDraft,
	type IndicatorKind,
} from "@/lib/journal/indicators";
import {
	useCreateIndicator,
	useDeleteIndicator,
	useIndicators,
	useUpdateIndicator,
} from "@/lib/queries/journal";
import type { IndicatorRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

const KINDS: { value: IndicatorKind; help: string }[] = [
	{
		value: "scale",
		help: "Une note entière entre deux bornes, par exemple de 0 à 10.",
	},
	{ value: "number", help: "Un nombre libre, avec son unité." },
	{ value: "yes_no", help: "Une réponse par oui ou par non." },
	{ value: "choice", help: "Une valeur parmi une liste que tu définis." },
];

const CADENCES: { value: IndicatorCadence; label: string; help: string }[] = [
	{ value: "daily", label: "Chaque jour", help: "Une valeur par jour." },
	{
		value: "weekly",
		label: "Chaque semaine",
		help: "Une valeur par semaine, dans la section « Cette semaine ».",
	},
	{
		value: "periodic",
		label: "Tous les n jours",
		help: "Un bilan de temps en temps, noté le jour où tu le fais, dans la section « Bilans ». Entre deux, le journal dit quand vient le prochain.",
	},
];

const DIRECTIONS: { value: boolean | null; label: string }[] = [
	{ value: null, label: "Neutre" },
	{ value: true, label: "Plus bas = mieux" },
	{ value: false, label: "Plus haut = mieux" },
];

// The database refuses two indicators of the same name for a user (unique index)
const isDuplicateName = (error: unknown) =>
	(error as { code?: string } | null)?.code === "23505";

// The form of an indicator, new or existing. The kind is chosen at creation only: the values already
// entered depend on it.
function IndicatorForm(props: {
	indicator: IndicatorRow | null;
	initial: IndicatorDraft;
	/** Position of a new indicator: after the others */
	nextPosition: number;
	/** Groups already used, to pick one */
	groups: string[];
	/** Other indicators shown on the home screen (still entered) */
	pinnedOthers: number;
}) {
	const router = useRouter();
	const themeColors = useThemeColors();
	const createIndicator = useCreateIndicator();
	const updateIndicator = useUpdateIndicator();
	const deleteIndicator = useDeleteIndicator();
	const [draft, setDraft] = useState(props.initial);
	// Problems are shown once a save was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);
	// Set when « Épingler » is refused: two indicators are pinned already
	const [pinRefused, setPinRefused] = useState(false);
	const scroll = useFormScroll();

	const existing = props.indicator;
	const isDirty = !isSameForm(draft, props.initial);
	const guard = useUnsavedChangesGuard(isDirty);
	const checked = submitted ? validateDraft(draft) : null;
	const errorFor = (field: DraftField) =>
		checked && !checked.ok && checked.field === field ? checked.message : null;
	const isSaving = createIndicator.isPending || updateIndicator.isPending;
	const kind = KINDS.find((option) => option.value === draft.kind);
	const cadence = CADENCES.find((option) => option.value === draft.cadence);

	const showError = (fallback: string) => (error: unknown) =>
		Alert.alert(
			"Erreur",
			isDuplicateName(error)
				? "Un indicateur porte déjà ce nom."
				: errorMessage(error, fallback),
		);

	const save = () => {
		if (isSaving) return;
		const result = validateDraft(draft);
		if (!result.ok) {
			setSubmitted(true);
			scroll.reveal(result.field);
			return;
		}
		const options = {
			onSuccess: () => guard.leave(() => router.back()),
			onError: showError("Impossible d’enregistrer l’indicateur."),
		};
		if (existing) {
			// The kind never changes
			const { kind: _kind, ...changes } = result.values;
			updateIndicator.mutate({ id: existing.id, changes }, options);
		} else {
			createIndicator.mutate(
				{ ...result.values, position: props.nextPosition },
				options,
			);
		}
	};

	const setArchived = (archived: boolean) => {
		if (!existing) return;
		updateIndicator.mutate(
			{
				id: existing.id,
				changes: archiveChanges(existing, archived, props.pinnedOthers),
			},
			{
				onSuccess: () => guard.leave(() => router.back()),
				onError: showError(
					archived
						? "Impossible d’archiver l’indicateur."
						: "Impossible de désarchiver l’indicateur.",
				),
			},
		);
	};

	const confirmDelete = () => {
		if (!existing) return;
		Alert.alert(
			`Supprimer « ${existing.name} » ?`,
			"Toutes les valeurs notées pour cet indicateur sont supprimées, ainsi que les critères et points de vigilance de parcours qui le lisent. Pour le retirer de la saisie en gardant son historique, archive-le.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteIndicator.mutate(existing.id, {
							onSuccess: () => guard.leave(() => router.back()),
							onError: showError("Impossible de supprimer l’indicateur."),
						}),
				},
			],
		);
	};

	// Two indicators at most on the home screen: one has to be removed first
	const setPinned = (pinned: boolean) => {
		if (pinned && props.pinnedOthers >= MAX_PINNED) {
			setPinRefused(true);
			return;
		}
		setPinRefused(false);
		setDraft({ ...draft, pinned });
	};

	const setChoice = (index: number, value: string) =>
		setDraft({
			...draft,
			choices: draft.choices.map((choice, i) => (i === index ? value : choice)),
		});

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				title={existing ? existing.name : "Nouvel indicateur"}
				canSave={!existing || isDirty}
				isSaving={isSaving}
				onSave={save}
				onCancel={() => router.back()}
			/>
			<View ref={scroll.field("name")} className="gap-2">
				<Text className="text-lg font-semibold">Nom</Text>
				<Input
					ref={scroll.input("name")}
					isInvalid={errorFor("name") !== null}
					value={draft.name}
					onChangeText={(name) => setDraft({ ...draft, name })}
					placeholder="Ce que tu veux noter"
					maxLength={NAME_MAX_LENGTH}
					autoFocus={!existing && draft.name === ""}
					returnKeyType="done"
				/>
				<FormError message={errorFor("name")} />
			</View>

			<View className="gap-2">
				<Text className="text-lg font-semibold">Type</Text>
				{existing ? (
					<Text className="text-muted">
						{KIND_LABELS[draft.kind]}. Le type ne change plus une fois
						l’indicateur créé.
					</Text>
				) : (
					<>
						<View className="flex-row flex-wrap gap-2">
							{KINDS.map((option) => (
								<Chip
									key={option.value}
									label={KIND_LABELS[option.value]}
									isSelected={draft.kind === option.value}
									onPress={() =>
										setDraft({
											...draft,
											kind: option.value,
											// A scale starts from 0 to 10; a number has no bounds unless given
											min: option.value === "scale" ? "0" : "",
											max: option.value === "scale" ? "10" : "",
										})
									}
								/>
							))}
						</View>
						{kind && <Text className="text-sm text-muted">{kind.help}</Text>}
					</>
				)}
			</View>

			{(draft.kind === "scale" || draft.kind === "number") && (
				<View ref={scroll.field("bounds")} className="gap-2">
					<Text className="text-lg font-semibold">Bornes</Text>
					<View className="flex-row gap-2">
						<View className="flex-1">
							<Text className="text-xs text-muted mb-1">Minimum</Text>
							<Input
								ref={scroll.input("bounds")}
								isInvalid={errorFor("bounds") !== null}
								variant="secondary"
								value={draft.min}
								onChangeText={(min) => setDraft({ ...draft, min })}
								keyboardType="numbers-and-punctuation"
								placeholder={draft.kind === "scale" ? "0" : "Aucun"}
							/>
						</View>
						<View className="flex-1">
							<Text className="text-xs text-muted mb-1">Maximum</Text>
							<Input
								isInvalid={errorFor("bounds") !== null}
								variant="secondary"
								value={draft.max}
								onChangeText={(max) => setDraft({ ...draft, max })}
								keyboardType="numbers-and-punctuation"
								placeholder={draft.kind === "scale" ? "10" : "Aucun"}
							/>
						</View>
						{draft.kind === "number" && (
							<View className="flex-1">
								<Text className="text-xs text-muted mb-1">Unité</Text>
								<Input
									isInvalid={errorFor("unit") !== null}
									variant="secondary"
									value={draft.unit}
									onChangeText={(unit) => setDraft({ ...draft, unit })}
									maxLength={UNIT_MAX_LENGTH}
									autoCapitalize="none"
									placeholder="h, kg, min…"
								/>
							</View>
						)}
					</View>
					<FormError message={errorFor("bounds") ?? errorFor("unit")} />
					{existing && (
						<Text className="text-xs text-muted">
							Les valeurs déjà notées restent telles quelles.
						</Text>
					)}
				</View>
			)}

			{draft.kind === "choice" && (
				<View ref={scroll.field("choices")} className="gap-2">
					<Text className="text-lg font-semibold">Choix</Text>
					{draft.choices.map((choice, index) => (
						<View key={index} className="flex-row items-center gap-2">
							<Input
								className="flex-1"
								variant="secondary"
								value={choice}
								onChangeText={(value) => setChoice(index, value)}
								placeholder={`Choix ${index + 1}`}
							/>
							{draft.choices.length > 2 && (
								<Pressable
									onPress={() =>
										setDraft({
											...draft,
											choices: draft.choices.filter((_, i) => i !== index),
										})
									}
									accessibilityRole="button"
									accessibilityLabel={`Retirer le choix ${index + 1}`}
									className="p-2 rounded-lg bg-default"
								>
									<Minus size={16} color={themeColors.foreground} />
								</Pressable>
							)}
						</View>
					))}
					<FormError message={errorFor("choices")} />
					{draft.choices.length < MAX_CHOICES && (
						<Button
							variant="secondary"
							onPress={() =>
								setDraft({ ...draft, choices: [...draft.choices, ""] })
							}
						>
							<Plus size={16} color={themeColors.foreground} />
							<Button.Label>Ajouter un choix</Button.Label>
						</Button>
					)}
					{existing && (
						<Text className="text-xs text-muted">
							Une valeur déjà notée garde son choix, même retiré de la liste.
						</Text>
					)}
				</View>
			)}

			<View className="gap-2">
				<Text className="text-lg font-semibold">Fréquence</Text>
				<View className="flex-row flex-wrap gap-2">
					{CADENCES.map((option) => (
						<Chip
							key={option.value}
							label={option.label}
							isSelected={draft.cadence === option.value}
							onPress={() => setDraft({ ...draft, cadence: option.value })}
						/>
					))}
				</View>
				{cadence && <Text className="text-sm text-muted">{cadence.help}</Text>}
				{draft.cadence === "periodic" && (
					<View ref={scroll.field("interval")} className="gap-1">
						<View className="flex-row items-center gap-2">
							<Text className="text-muted">Tous les</Text>
							<View className="w-20">
								<Input
									ref={scroll.input("interval")}
									isInvalid={errorFor("interval") !== null}
									value={draft.intervalDays}
									onChangeText={(intervalDays) =>
										setDraft({ ...draft, intervalDays })
									}
									keyboardType="number-pad"
									placeholder="28"
								/>
							</View>
							<Text className="text-muted">jours</Text>
						</View>
						<FormError message={errorFor("interval")} />
					</View>
				)}
				{existing && draft.cadence !== existing.cadence && (
					<Text className="text-sm text-muted">
						Les valeurs déjà notées restent à leur date : elles apparaissent
						dans les courbes et l’export, pas toujours dans la saisie.
					</Text>
				)}
			</View>

			{(draft.kind === "scale" || draft.kind === "number") && (
				<View className="gap-2">
					<Text className="text-lg font-semibold">Sens</Text>
					<Text className="text-sm text-muted">
						Sert à colorer la tendance dans les courbes.
					</Text>
					<View className="flex-row flex-wrap gap-2">
						{DIRECTIONS.map((option) => (
							<Chip
								key={option.label}
								label={option.label}
								isSelected={draft.lowerIsBetter === option.value}
								onPress={() =>
									setDraft({ ...draft, lowerIsBetter: option.value })
								}
							/>
						))}
					</View>
				</View>
			)}

			<View ref={scroll.field("groupName")} className="gap-2">
				<Text className="text-lg font-semibold">Groupe</Text>
				<Text className="text-sm text-muted">
					Facultatif : les indicateurs d’un même groupe sont affichés ensemble.
				</Text>
				<Input
					ref={scroll.input("groupName")}
					isInvalid={errorFor("groupName") !== null}
					value={draft.groupName}
					onChangeText={(groupName) => setDraft({ ...draft, groupName })}
					placeholder="Par exemple « Nuit »"
					maxLength={GROUP_MAX_LENGTH}
					clearButtonMode="while-editing"
				/>
				<FormError message={errorFor("groupName")} />
				{props.groups.length > 0 && (
					<View className="flex-row flex-wrap gap-2">
						{props.groups.map((group) => (
							<Chip
								key={group}
								label={group}
								isSelected={draft.groupName.trim() === group}
								onPress={() =>
									setDraft({
										...draft,
										groupName: draft.groupName.trim() === group ? "" : group,
									})
								}
							/>
						))}
					</View>
				)}
			</View>

			<View className="flex-row items-center justify-between gap-4">
				<View className="flex-1">
					<Text className="text-lg font-semibold">Épingler</Text>
					<Text className="text-sm text-muted">
						En tête de Progression, avec sa dernière valeur et la comparaison
						avec tes débuts ({MAX_PINNED} indicateurs au plus).
					</Text>
				</View>
				<Host matchContents>
					<Switch value={draft.pinned} onValueChange={setPinned} />
				</Host>
			</View>
			<FormError
				className="-mt-4"
				message={
					pinRefused
						? `${MAX_PINNED} indicateurs au plus sont épinglés. Retire d’abord l’un des autres.`
						: null
				}
			/>

			{existing && (
				<View className="gap-2">
					<Button
						variant="secondary"
						isDisabled={updateIndicator.isPending}
						onPress={() => setArchived(existing.archived_at === null)}
					>
						{existing.archived_at === null ? (
							<Archive size={16} color={themeColors.foreground} />
						) : (
							<ArchiveRestore size={16} color={themeColors.foreground} />
						)}
						<Button.Label>
							{existing.archived_at === null ? "Archiver" : "Désarchiver"}
						</Button.Label>
					</Button>
					<Text className="text-xs text-muted">
						Un indicateur archivé n’est plus saisi ; son historique reste dans
						les courbes et l’export.
					</Text>
					<Button
						variant="danger-soft"
						isDisabled={deleteIndicator.isPending}
						onPress={confirmDelete}
					>
						<Button.Label>Supprimer l’indicateur</Button.Label>
					</Button>
				</View>
			)}
		</FormScreen>
	);
}

// Creates an indicator (`/indicator-edit/new`, optionally from a model) or edits one
export default function IndicatorScreen() {
	const { id, template } = useLocalSearchParams<{
		id: string;
		template?: string;
	}>();
	const router = useRouter();
	const indicatorsQuery = useIndicators();
	const themeColors = useThemeColors();

	if (indicatorsQuery.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator size="large" color={themeColors.mutedForeground} />
			</View>
		);
	}
	if (!indicatorsQuery.data) {
		return (
			<View className="flex-1 items-center justify-center gap-4 bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					{errorMessage(
						indicatorsQuery.error,
						"Impossible de charger l’indicateur.",
					)}
				</Text>
				<Button variant="secondary" onPress={() => indicatorsQuery.refetch()}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	}

	const all = indicatorsQuery.data;
	const isNew = id === "new";
	const indicator = isNew ? null : (all.find((row) => row.id === id) ?? null);
	if (!isNew && !indicator) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">Indicateur introuvable.</Text>
			</View>
		);
	}

	const groups = [
		...new Set(
			all.flatMap((row) => (row.group_name ? [row.group_name.trim()] : [])),
		),
	];
	const initial = indicator
		? draftFromIndicator(indicator)
		: (INDICATOR_TEMPLATES.find((model) => model.name === template) ??
			emptyDraft());

	return (
		<IndicatorForm
			key={id}
			indicator={indicator}
			initial={initial}
			nextPosition={Math.max(0, ...all.map((row) => row.position)) + 1}
			groups={groups}
			pinnedOthers={
				pinnedIndicators(all).filter((row) => row.id !== indicator?.id).length
			}
		/>
	);
}
