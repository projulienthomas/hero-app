import { Host, Switch } from "@expo/ui";
import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import {
	Archive,
	ArchiveRestore,
	ArrowDown,
	ArrowUp,
	ChevronRight,
	Pencil,
	Plus,
	Trash2,
} from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { CriterionForm } from "@/components/criterion-form";
import { DayField } from "@/components/day-field";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { issueFor, isSameForm } from "@/lib/form";
import { addDays, dayKeyOf } from "@/lib/journal/dates";
import { activeIndicators } from "@/lib/journal/indicators";
import {
	documentOf,
	emptyDocument,
	episodeRuleLabels,
	NAME_MAX,
	newCriterion,
	NOTE_MAX,
	type CriterionDraft,
	type PathwayDocument,
} from "@/lib/pathway/document";
import { pathwayIssues } from "@/lib/pathway/editor-checks";
import { ruleText } from "@/lib/pathway/explain";
import { pathwayState } from "@/lib/pathway/position";
import { useIndicators } from "@/lib/queries/journal";
import {
	useDeletePathway,
	usePathways,
	useSavePathway,
	useUpdatePathway,
} from "@/lib/queries/pathways";
import { usePrograms } from "@/lib/queries/programs";
import type {
	IndicatorRow,
	PathwayDetail,
	ProgramListItem,
} from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The database refuses two pathways (or two stages of one) with the same name
const isDuplicateName = (error: unknown) =>
	(error as { code?: string } | null)?.code === "23505";

function PathwayForm(props: {
	id: string;
	existing: PathwayDetail | null;
	initial: PathwayDocument;
	indicators: IndicatorRow[];
	programs: ProgramListItem[];
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const savePathway = useSavePathway();
	const updatePathway = useUpdatePathway();
	const deletePathway = useDeletePathway();
	const today = dayKeyOf(new Date());
	const [doc, setDoc] = useState(props.initial);
	const [editing, setEditing] = useState<{
		criterion: CriterionDraft;
		isNew: boolean;
	} | null>(null);
	// Whether the watch rule being edited differs from what it was
	const [criterionDirty, setCriterionDirty] = useState(false);
	// Problems are shown once a save was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);
	// The current stage, when its removal was refused
	const [removeRefused, setRemoveRefused] = useState<string | null>(null);
	const scroll = useFormScroll();

	const isDirty =
		!isSameForm(doc, props.initial) || (editing !== null && criterionDirty);
	const guard = useUnsavedChangesGuard(isDirty);
	const issues = submitted ? pathwayIssues(doc) : [];

	const existing = props.existing;
	const currentStageId = existing
		? pathwayState(existing.id, existing.stages, existing.transitions, today)
				.stageId
		: null;
	const indicators = activeIndicators(props.indicators).filter(
		(indicator) => indicator.kind !== "choice",
	);
	const allDays = props.programs.flatMap((program) =>
		program.program_days.map((day) => ({ id: day.id, name: day.name })),
	);
	const hasBaseline = doc.baseline_from !== null;

	const setStages = (stages: PathwayDocument["stages"]) =>
		setDoc({ ...doc, stages });

	const addStage = () =>
		setStages([
			...doc.stages,
			{
				id: randomUUID(),
				name: `Étape ${doc.stages.length + 1}`,
				expected_days: null,
				note: null,
				program_day_ids: [],
				groups: [],
				criteria: [],
			},
		]);

	const move = (index: number, offset: -1 | 1) => {
		const target = index + offset;
		if (target < 0 || target >= doc.stages.length) return;
		const stages = [...doc.stages];
		[stages[index], stages[target]] = [stages[target], stages[index]];
		setStages(stages);
	};

	const removeStage = (stageId: string) => {
		if (stageId === currentStageId) {
			setRemoveRefused(stageId);
			return;
		}
		setRemoveRefused(null);
		setStages(doc.stages.filter((stage) => stage.id !== stageId));
	};

	// Checks and cleans the document; null, with the problems shown, when something is wrong
	const checked = (): PathwayDocument | null => {
		const found = pathwayIssues(doc);
		if (found.length > 0) {
			setSubmitted(true);
			scroll.reveal(found[0].field);
			return null;
		}
		return {
			...doc,
			name: doc.name.trim(),
			note: doc.note?.trim() ? doc.note.trim() : null,
			stages: doc.stages.map((stage) => ({
				...stage,
				name: stage.name.trim(),
			})),
		};
	};

	const save = (then: () => void) => {
		if (savePathway.isPending) return;
		const document = checked();
		if (!document) return;
		savePathway.mutate(
			{ id: props.id, document },
			{
				onSuccess: then,
				onError: (error) =>
					Alert.alert(
						"Erreur",
						isDuplicateName(error)
							? "Ce nom est déjà pris par un autre parcours ou une autre étape."
							: errorMessage(error, "Impossible d’enregistrer le parcours."),
					),
			},
		);
	};

	const openStage = (stageId: string) =>
		save(() => router.push(`/stage-edit/${stageId}`));

	const keepWatch = (criterion: CriterionDraft) => {
		setDoc({
			...doc,
			watch: doc.watch.some((item) => item.id === criterion.id)
				? doc.watch.map((item) => (item.id === criterion.id ? criterion : item))
				: [...doc.watch, criterion],
		});
		setEditing(null);
	};

	const confirmDelete = () => {
		if (!existing) return;
		Alert.alert(
			`Supprimer « ${existing.name} » ?`,
			"Ses étapes, ses critères et l’historique de ses passages sont supprimés. Ton journal et tes séances restent. Pour le mettre de côté en gardant son historique, archive-le.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deletePathway.mutate(existing.id, {
							onSuccess: () => guard.leave(() => router.dismissTo("/")),
							onError: (error) =>
								Alert.alert(
									"Erreur",
									errorMessage(error, "Impossible de supprimer le parcours."),
								),
						}),
				},
			],
		);
	};

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				title={existing ? existing.name : "Nouveau parcours"}
				canSave={!existing || isDirty}
				isSaving={savePathway.isPending}
				onSave={() =>
					save(() =>
						guard.leave(() =>
							existing ? router.back() : router.replace(`/pathway/${props.id}`),
						),
					)
				}
				onCancel={() => router.back()}
			/>
			<View className="gap-3">
				<Text className="text-lg font-semibold">Parcours</Text>
				<View ref={scroll.field("name")} className="gap-1">
					<Input
						ref={scroll.input("name")}
						isInvalid={issueFor(issues, "name") !== null}
						value={doc.name}
						onChangeText={(name) => setDoc({ ...doc, name })}
						placeholder="Nom du parcours"
						maxLength={NAME_MAX}
						autoFocus={!existing}
					/>
					<FormError message={issueFor(issues, "name")} />
				</View>
				<TextArea
					value={doc.note ?? ""}
					onChangeText={(note) => setDoc({ ...doc, note })}
					placeholder="Note"
					maxLength={NOTE_MAX}
					className="min-h-[80px]"
				/>
			</View>

			<View ref={scroll.field("baseline")} className="gap-3">
				<View className="flex-row items-center justify-between gap-4">
					<View className="flex-1 gap-0.5">
						<Text className="text-lg font-semibold">Période de référence</Text>
						<Text className="text-sm text-muted">
							Des jours auxquels un critère peut comparer une moyenne.
						</Text>
					</View>
					<Host matchContents>
						<Switch
							value={hasBaseline}
							onValueChange={(on) =>
								setDoc({
									...doc,
									baseline_from: on ? addDays(today, -13) : null,
									baseline_to: on ? today : null,
								})
							}
						/>
					</Host>
				</View>
				<FormError message={issueFor(issues, "baseline")} />
				{doc.baseline_from && doc.baseline_to && (
					<View className="gap-2">
						<DayField
							label="Du"
							value={doc.baseline_from}
							max={doc.baseline_to}
							onChange={(day) => setDoc({ ...doc, baseline_from: day })}
						/>
						<DayField
							label="Au"
							value={doc.baseline_to}
							min={doc.baseline_from}
							max={today}
							onChange={(day) => setDoc({ ...doc, baseline_to: day })}
						/>
					</View>
				)}
			</View>

			<View className="gap-3">
				<View className="gap-0.5">
					<Text className="text-lg font-semibold">Étapes</Text>
					<Text className="text-sm text-muted">
						Dans l’ordre où tu les suis. Leurs critères et leurs jours se
						règlent dans chaque étape.
					</Text>
				</View>
				{doc.stages.map((stage, index) => (
					<View
						key={stage.id}
						ref={scroll.field(`stage:${stage.id}`)}
						className="gap-2 rounded-card bg-surface p-3"
					>
						<View className="flex-row items-center gap-2">
							<Text className="w-6 text-center text-sm text-muted">
								{index + 1}
							</Text>
							<View className="flex-1">
								<Input
									variant="secondary"
									value={stage.name}
									onChangeText={(name) =>
										setStages(
											doc.stages.map((item) =>
												item.id === stage.id ? { ...item, name } : item,
											),
										)
									}
									maxLength={NAME_MAX}
								/>
							</View>
							<Pressable
								onPress={() => move(index, -1)}
								disabled={index === 0}
								accessibilityRole="button"
								accessibilityLabel="Monter"
								className="p-1.5"
							>
								<ArrowUp
									size={16}
									color={colors.mutedForeground}
									opacity={index === 0 ? 0.3 : 1}
								/>
							</Pressable>
							<Pressable
								onPress={() => move(index, 1)}
								disabled={index === doc.stages.length - 1}
								accessibilityRole="button"
								accessibilityLabel="Descendre"
								className="p-1.5"
							>
								<ArrowDown
									size={16}
									color={colors.mutedForeground}
									opacity={index === doc.stages.length - 1 ? 0.3 : 1}
								/>
							</Pressable>
							<Pressable
								onPress={() => removeStage(stage.id)}
								accessibilityRole="button"
								accessibilityLabel="Supprimer l’étape"
								className="p-1.5"
							>
								<Trash2 size={16} color={colors.mutedForeground} />
							</Pressable>
						</View>
						<FormError
							message={
								issueFor(issues, `stage:${stage.id}`) ??
								(removeRefused === stage.id
									? "L’étape en cours ne peut pas être supprimée : change d’étape d’abord."
									: null)
							}
						/>
						<Pressable
							onPress={() => openStage(stage.id)}
							accessibilityRole="button"
							className="flex-row items-center gap-2 rounded-xl bg-default px-3 py-2.5 active:opacity-70"
						>
							<Text className="flex-1 text-sm text-muted">
								{stage.criteria.filter((c) => c.role === "advance").length}{" "}
								critère
								{stage.criteria.filter((c) => c.role === "advance").length > 1
									? "s"
									: ""}{" "}
								· {stage.program_day_ids.length} jour
								{stage.program_day_ids.length > 1 ? "s" : ""} de programme
								{stage.id === currentStageId ? " · en cours" : ""}
							</Text>
							<Text className="text-sm text-accent">Critères et jours</Text>
							<ChevronRight size={16} color={colors.brand} />
						</Pressable>
					</View>
				))}
				<Button variant="secondary" onPress={addStage}>
					<Plus size={16} color={colors.foreground} />
					<Button.Label>Ajouter une étape</Button.Label>
				</Button>
			</View>

			<View ref={scroll.field("watch")} className="gap-3">
				<View className="gap-0.5">
					<Text className="text-lg font-semibold">
						Points de vigilance du parcours
					</Text>
					<Text className="text-sm text-muted">
						Valent pour toutes les étapes.
					</Text>
					<FormError message={issueFor(issues, "watch")} />
				</View>
				{doc.watch.length > 0 && (
					<View className="rounded-card bg-surface px-4">
						{doc.watch.map((c, index) =>
							editing?.criterion.id === c.id ? null : (
								<View
									key={c.id}
									className={cn(
										"flex-row items-center gap-2 py-3",
										index > 0 && "border-t border-border",
									)}
								>
									<View className="flex-1 gap-0.5">
										<Text className="text-base">
											{ruleText(
												{
													...c,
													stage_id: null,
													position: 0,
													confirmed_on: null,
												},
												{
													indicator:
														props.indicators.find(
															(item) => item.id === c.indicator_id,
														) ?? null,
													dayName:
														allDays.find((day) => day.id === c.program_day_id)
															?.name ?? null,
													ruleNames: episodeRuleLabels(doc, c),
												},
											)}
										</Text>
										{c.kind !== "manual" && (
											<Text className="text-xs text-muted">
												{c.watch_action === "retreat"
													? "Propose l’étape précédente"
													: "Alerte"}
												{c.label ? ` · « ${c.label} »` : ""}
											</Text>
										)}
									</View>
									<Pressable
										onPress={() =>
											!editing && setEditing({ criterion: c, isNew: false })
										}
										accessibilityRole="button"
										accessibilityLabel="Modifier"
										className="p-1.5"
									>
										<Pencil size={16} color={colors.mutedForeground} />
									</Pressable>
									<Pressable
										onPress={() =>
											setDoc({
												...doc,
												watch: doc.watch.filter((item) => item.id !== c.id),
											})
										}
										accessibilityRole="button"
										accessibilityLabel="Supprimer"
										className="p-1.5"
									>
										<Trash2 size={16} color={colors.mutedForeground} />
									</Pressable>
								</View>
							),
						)}
					</View>
				)}
				{editing ? (
					<CriterionForm
						key={editing.criterion.id}
						initial={editing.criterion}
						isNew={editing.isNew}
						indicators={indicators}
						days={allDays}
						groups={[]}
						hasBaseline={hasBaseline}
						ruleNames={episodeRuleLabels(doc, editing.criterion)}
						onSave={keepWatch}
						onCancel={() => setEditing(null)}
						scroll={scroll}
						onDirtyChange={setCriterionDirty}
					/>
				) : (
					<Button
						variant="secondary"
						onPress={() =>
							setEditing({
								criterion: newCriterion(randomUUID(), "indicator", "watch"),
								isNew: true,
							})
						}
					>
						<Plus size={16} color={colors.foreground} />
						<Button.Label>Ajouter un point de vigilance</Button.Label>
					</Button>
				)}
			</View>

			{existing && (
				<View className="gap-2">
					<Button
						variant="secondary"
						isDisabled={updatePathway.isPending}
						onPress={() =>
							updatePathway.mutate(
								{
									id: existing.id,
									changes: {
										archived_at: existing.archived_at
											? null
											: new Date().toISOString(),
									},
								},
								{ onSuccess: () => guard.leave(() => router.back()) },
							)
						}
					>
						{existing.archived_at ? (
							<ArchiveRestore size={16} color={colors.foreground} />
						) : (
							<Archive size={16} color={colors.foreground} />
						)}
						<Button.Label>
							{existing.archived_at ? "Désarchiver" : "Archiver"}
						</Button.Label>
					</Button>
					<Button variant="danger-soft" onPress={confirmDelete}>
						<Trash2 size={16} color={colors.destructive} />
						<Button.Label>Supprimer le parcours</Button.Label>
					</Button>
				</View>
			)}
		</FormScreen>
	);
}

// Creates ("new") or edits a pathway: its name and note, its baseline period, its stages in order,
// and the watch rules of the whole pathway. Saved in one go with save_pathway.
export default function PathwayEditScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const pathways = usePathways();
	const indicators = useIndicators();
	const programs = usePrograms();
	// A new pathway gets its id now: saving twice writes the same pathway
	const [newId] = useState(() => randomUUID());

	const isNew = params.id === "new";
	const id = isNew ? newId : params.id;
	// Once a new pathway is saved, it is edited as an existing one
	const existing = (pathways.data ?? []).find((item) => item.id === id) ?? null;

	if (pathways.isLoading || indicators.isLoading || programs.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator color={colors.mutedForeground} />
			</View>
		);
	}
	if (!isNew && !existing) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					{pathways.error
						? errorMessage(pathways.error, "Impossible de charger le parcours.")
						: "Ce parcours n’existe plus."}
				</Text>
			</View>
		);
	}

	return (
		<PathwayForm
			// Every save (here or in a stage) changes updated_at: the form starts again from what is saved,
			// so it never sends back an older copy of a stage
			key={`${id}:${existing?.updated_at ?? "new"}`}
			id={id}
			existing={existing}
			initial={existing ? documentOf(existing) : emptyDocument()}
			indicators={indicators.data ?? []}
			programs={programs.data ?? []}
		/>
	);
}
