import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import { Minus, Pencil, Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { Chip } from "@/components/chip";
import { CriterionForm } from "@/components/criterion-form";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { issueFor, isSameForm, type FieldIssue } from "@/lib/form";
import { activeIndicators } from "@/lib/journal/indicators";
import { cadenceText } from "@/lib/pathway/cadence";
import {
	documentOf,
	episodeRuleLabels,
	LABEL_MAX,
	NAME_MAX,
	newCriterion,
	NOTE_MAX,
	stageIssue,
	type CriterionDraft,
	type PathwayDocument,
	type StageDraft,
} from "@/lib/pathway/document";
import { episodeIssues, expectedDaysOf } from "@/lib/pathway/editor-checks";
import { ruleText } from "@/lib/pathway/explain";
import type { CriterionRole } from "@/lib/pathway/model";
import { useIndicators } from "@/lib/queries/journal";
import { useMovements } from "@/lib/queries/movements";
import { usePathways, useSavePathway } from "@/lib/queries/pathways";
import { usePrograms } from "@/lib/queries/programs";
import type {
	IndicatorRow,
	Movement,
	ProgramListItem,
} from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Editing = { criterion: CriterionDraft; isNew: boolean } | null;

function SectionTitle(props: { title: string; help?: string }) {
	return (
		<View className="gap-0.5">
			<Text className="text-lg font-semibold">{props.title}</Text>
			{props.help && <Text className="text-sm text-muted">{props.help}</Text>}
		</View>
	);
}

// The form of a stage, inside the document of its pathway: saved whole with save_pathway
function StageForm(props: {
	pathwayId: string;
	document: PathwayDocument;
	stageId: string;
	indicators: IndicatorRow[];
	programs: ProgramListItem[];
	/** The user's movements and the library, for performance criteria */
	movements: Movement[];
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const savePathway = useSavePathway();
	const initial = props.document.stages.find(
		(stage) => stage.id === props.stageId,
	) as StageDraft;
	const initialExpected =
		initial.expected_days === null ? "" : String(initial.expected_days);
	const [stage, setStage] = useState(initial);
	const [expected, setExpected] = useState(initialExpected);
	const [editing, setEditing] = useState<Editing>(null);
	// Whether the criterion being edited differs from what it was
	const [criterionDirty, setCriterionDirty] = useState(false);
	// Problems are shown once a save was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);
	const scroll = useFormScroll();

	const isDirty =
		!isSameForm(stage, initial) ||
		expected !== initialExpected ||
		(editing !== null && criterionDirty);
	const guard = useUnsavedChangesGuard(isDirty);

	const indicators = activeIndicators(props.indicators).filter(
		(indicator) => indicator.kind !== "choice",
	);
	const allDays = props.programs.flatMap((program) =>
		program.program_days.map((day) => ({
			id: day.id,
			name: day.name,
			programName: program.name,
		})),
	);
	// An archived program is only listed while the stage asks for one of its days
	const listedPrograms = props.programs.filter(
		(program) =>
			!program.archived_at ||
			program.program_days.some((day) =>
				initial.program_day_ids.includes(day.id),
			),
	);
	const countable = allDays.filter((day) =>
		stage.program_day_ids.includes(day.id),
	);
	const hasBaseline = props.document.baseline_from !== null;
	const nameOf = (c: CriterionDraft) =>
		ruleText(
			{ ...c, stage_id: null, position: 0, confirmed_on: null },
			{
				indicator:
					props.indicators.find((item) => item.id === c.indicator_id) ?? null,
				dayName:
					allDays.find((day) => day.id === c.program_day_id)?.name ?? null,
				movementName:
					props.movements.find((item) => item.id === c.movement_id)?.name ??
					null,
				ruleNames: episodeRuleLabels(props.document, c),
			},
		);

	const toggleDay = (dayId: string) =>
		setStage({
			...stage,
			program_day_ids: stage.program_day_ids.includes(dayId)
				? stage.program_day_ids.filter((id) => id !== dayId)
				: [...stage.program_day_ids, dayId],
		});

	const startNew = (role: CriterionRole) => {
		if (editing) return;
		setEditing({
			criterion: newCriterion(randomUUID(), "indicator", role),
			isNew: true,
		});
	};

	const keepCriterion = (criterion: CriterionDraft) => {
		const replace = (list: CriterionDraft[]) =>
			list.some((item) => item.id === criterion.id)
				? list.map((item) => (item.id === criterion.id ? criterion : item))
				: [...list, criterion];
		setStage({ ...stage, criteria: replace(stage.criteria) });
		setEditing(null);
	};

	const removeCriterion = (criterion: CriterionDraft) =>
		setStage({
			...stage,
			criteria: stage.criteria.filter((item) => item.id !== criterion.id),
		});

	const addGroup = () =>
		setStage({
			...stage,
			groups: [
				...stage.groups,
				{
					id: randomUUID(),
					label: null,
					min_met: 1,
				},
			],
		});

	// The stage as it is saved: texts trimmed, the indicative length from its field
	const cleaned = (days: number | null): StageDraft => ({
		...stage,
		name: stage.name.trim(),
		note: stage.note?.trim() ? stage.note.trim() : null,
		expected_days: days,
		groups: stage.groups.map((group) => ({
			...group,
			label: group.label?.trim() ? group.label.trim() : null,
		})),
	});

	// The pathway's document with this stage as edited
	const withStage = (next: StageDraft): PathwayDocument => ({
		...props.document,
		stages: props.document.stages.map((item) =>
			item.id === next.id ? next : item,
		),
	});

	// Every problem of the form, in the order of the screen
	const problems = (): FieldIssue[] => {
		const found: FieldIssue[] = [];
		const problem = stageIssue(cleaned(null));
		if (problem?.field === "name") found.push(problem);
		const days = expectedDaysOf(expected);
		if (!days.ok) found.push({ field: "expected", message: days.message });
		if (problem && problem.field !== "name") found.push(problem);
		// An episode of this stage left with no watch rule to read
		const episode = episodeIssues(withStage(cleaned(null))).find(
			(item) => item.stageId === stage.id,
		);
		if (episode) found.push({ field: "watch", message: episode.message });
		return found;
	};
	const issues = submitted ? problems() : [];

	const save = () => {
		if (savePathway.isPending) return;
		const found = problems();
		if (found.length > 0) {
			setSubmitted(true);
			scroll.reveal(found[0].field);
			return;
		}
		const days = expectedDaysOf(expected);
		// Checked by problems() above
		if (!days.ok) return;
		savePathway.mutate(
			{ id: props.pathwayId, document: withStage(cleaned(days.days)) },
			{
				onSuccess: () => guard.leave(() => router.back()),
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer l’étape."),
					),
			},
		);
	};

	const criterionList = (role: CriterionRole) =>
		stage.criteria
			.filter((c) => c.role === role)
			.map((c, index) => {
				if (editing?.criterion.id === c.id) return null;
				const group = stage.groups.find((item) => item.id === c.group_id);
				return (
					<View
						key={c.id}
						className={cn(
							"flex-row items-center gap-2 py-3",
							index > 0 && "border-t border-border",
						)}
					>
						<View className="flex-1 gap-0.5">
							<Text className="text-base">{nameOf(c)}</Text>
							{group && (
								<Text className="text-xs text-muted">
									{group.label ?? "Groupe"}
								</Text>
							)}
							{role === "watch" && c.kind !== "manual" && (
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
							hitSlop={6}
							className="p-1.5"
						>
							<Pencil size={16} color={colors.mutedForeground} />
						</Pressable>
						<Pressable
							onPress={() => removeCriterion(c)}
							accessibilityRole="button"
							accessibilityLabel="Supprimer"
							hitSlop={6}
							className="p-1.5"
						>
							<Trash2 size={16} color={colors.mutedForeground} />
						</Pressable>
					</View>
				);
			});

	const editorFor = (role: CriterionRole) =>
		editing && editing.criterion.role === role ? (
			<CriterionForm
				key={editing.criterion.id}
				initial={editing.criterion}
				isNew={editing.isNew}
				indicators={indicators}
				days={countable.length > 0 ? countable : allDays}
				movements={props.movements}
				groups={stage.groups}
				hasBaseline={hasBaseline}
				ruleNames={episodeRuleLabels(props.document, editing.criterion)}
				onSave={keepCriterion}
				onCancel={() => setEditing(null)}
				scroll={scroll}
				onDirtyChange={setCriterionDirty}
			/>
		) : (
			<Button variant="secondary" onPress={() => startNew(role)}>
				<Plus size={16} color={colors.foreground} />
				<Button.Label>
					{role === "advance"
						? "Ajouter un critère"
						: "Ajouter un point de vigilance"}
				</Button.Label>
			</Button>
		);

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				title={initial.name}
				canSave={isDirty}
				isSaving={savePathway.isPending}
				onSave={save}
				onCancel={() => router.back()}
			/>
			<View className="gap-3">
				<SectionTitle title="Étape" />
				<View ref={scroll.field("name")} className="gap-1">
					<Input
						ref={scroll.input("name")}
						isInvalid={issueFor(issues, "name") !== null}
						value={stage.name}
						onChangeText={(name) => setStage({ ...stage, name })}
						placeholder="Nom de l’étape"
						maxLength={NAME_MAX}
					/>
					<FormError message={issueFor(issues, "name")} />
				</View>
				<View ref={scroll.field("expected")} className="gap-1">
					<Text className="text-xs text-muted">
						Durée indicative (jours), affichée seulement : le passage se fait
						sur critères
					</Text>
					<Input
						ref={scroll.input("expected")}
						isInvalid={issueFor(issues, "expected") !== null}
						variant="secondary"
						value={expected}
						onChangeText={setExpected}
						placeholder="Libre"
						keyboardType="number-pad"
					/>
					<FormError message={issueFor(issues, "expected")} />
				</View>
				<TextArea
					value={stage.note ?? ""}
					onChangeText={(note) => setStage({ ...stage, note })}
					placeholder="Note"
					maxLength={NOTE_MAX}
					className="min-h-[80px]"
				/>
			</View>

			<View className="gap-3">
				<SectionTitle
					title="À faire pendant cette étape"
					help="Un jour lié à une étape n’apparaît dans « Aujourd’hui » que pendant cette étape."
				/>
				{listedPrograms.map((program) => (
					<View key={program.id} className="gap-2">
						<Text className="text-sm font-medium text-muted">
							{program.name}
						</Text>
						<View className="flex-row flex-wrap gap-2">
							{program.program_days.map((day) => (
								<Chip
									key={day.id}
									label={day.name}
									isSelected={stage.program_day_ids.includes(day.id)}
									onPress={() => toggleDay(day.id)}
									accessibilityLabel={`${day.name}, ${cadenceText(day.cadence, day.cadence_count, day.min_gap_hours)}`}
								/>
							))}
						</View>
					</View>
				))}
			</View>

			<View className="gap-3">
				<SectionTitle
					title="Pour passer à la suite"
					help="L’application propose le passage quand tout est rempli ; tu confirmes."
				/>
				{stage.criteria.some((c) => c.role === "advance") && (
					<View className="rounded-card bg-surface px-4">
						{criterionList("advance")}
					</View>
				)}
				{editorFor("advance")}
			</View>

			<View className="gap-3">
				<SectionTitle
					title="Groupes « au moins k sur n »"
					help="Les critères d’un groupe comptent ensemble : le groupe est rempli quand au moins le nombre choisi l’est. Avec « au moins 1 », c’est « A ou B » : un seul suffit."
				/>
				{stage.groups.map((group, index) => {
					const count = stage.criteria.filter(
						(c) => c.group_id === group.id,
					).length;
					const setGroup = (changes: Partial<typeof group>) =>
						setStage({
							...stage,
							groups: stage.groups.map((item) =>
								item.id === group.id ? { ...item, ...changes } : item,
							),
						});
					return (
						<View
							key={group.id}
							ref={scroll.field(`group:${group.id}`)}
							className="gap-2 rounded-card bg-surface p-3"
						>
							<Input
								variant="secondary"
								value={group.label ?? ""}
								onChangeText={(label) => setGroup({ label })}
								placeholder={`Groupe ${index + 1}`}
								maxLength={LABEL_MAX}
							/>
							<View className="flex-row items-center gap-3">
								<Pressable
									onPress={() =>
										group.min_met > 1 &&
										setGroup({ min_met: group.min_met - 1 })
									}
									accessibilityRole="button"
									accessibilityLabel="Un de moins"
									className="h-9 w-9 items-center justify-center rounded-lg bg-default"
								>
									<Minus size={16} color={colors.foreground} />
								</Pressable>
								<Text className="flex-1 text-center text-base">
									{group.min_met === 1 && count > 1
										? `Un au choix sur ${count} (A ou B)`
										: `Au moins ${group.min_met} sur ${count}`}
								</Text>
								<Pressable
									onPress={() => setGroup({ min_met: group.min_met + 1 })}
									accessibilityRole="button"
									accessibilityLabel="Un de plus"
									className="h-9 w-9 items-center justify-center rounded-lg bg-default"
								>
									<Plus size={16} color={colors.foreground} />
								</Pressable>
								<Pressable
									onPress={() =>
										setStage({
											...stage,
											groups: stage.groups.filter(
												(item) => item.id !== group.id,
											),
											// Its criteria stay, required on their own
											criteria: stage.criteria.map((c) =>
												c.group_id === group.id ? { ...c, group_id: null } : c,
											),
										})
									}
									accessibilityRole="button"
									accessibilityLabel="Supprimer le groupe"
									className="p-1.5"
								>
									<Trash2 size={16} color={colors.mutedForeground} />
								</Pressable>
							</View>
							<FormError message={issueFor(issues, `group:${group.id}`)} />
							<Text className="text-xs text-muted">
								Range un critère dans ce groupe depuis sa fiche (crayon).
							</Text>
						</View>
					);
				})}
				<Button variant="ghost" onPress={addGroup}>
					<Plus size={16} color={colors.foreground} />
					<Button.Label>Ajouter un groupe</Button.Label>
				</Button>
			</View>

			<View ref={scroll.field("watch")} className="gap-3">
				<SectionTitle
					title="Points de vigilance de l’étape"
					help="Même mécanique qu’un critère ; quand la règle se vérifie, l’application affiche ton message ou propose l’étape précédente."
				/>
				<FormError message={issueFor(issues, "watch")} />
				{stage.criteria.some((c) => c.role === "watch") && (
					<View className="rounded-card bg-surface px-4">
						{criterionList("watch")}
					</View>
				)}
				{editorFor("watch")}
			</View>
		</FormScreen>
	);
}

// Edits a stage of a pathway: its name, indicative length and note, the program days it asks for, its
// criteria with their "k of n" groups, and its watch rules
export default function StageEditScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const pathways = usePathways();
	const indicators = useIndicators();
	const programs = usePrograms();
	const movements = useMovements();

	const pathway = (pathways.data ?? []).find((item) =>
		item.stages.some((stage) => stage.id === params.id),
	);

	if (pathways.isLoading || indicators.isLoading || programs.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator color={colors.mutedForeground} />
			</View>
		);
	}
	if (!pathway) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					{pathways.error
						? errorMessage(pathways.error, "Impossible de charger l’étape.")
						: "Cette étape n’existe plus."}
				</Text>
			</View>
		);
	}

	return (
		<StageForm
			key={pathway.updated_at}
			pathwayId={pathway.id}
			document={documentOf(pathway)}
			stageId={params.id}
			indicators={indicators.data ?? []}
			programs={programs.data ?? []}
			movements={movements.data ?? []}
		/>
	);
}
