import { Host, Switch } from "@expo/ui";
import { randomUUID } from "expo-crypto";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import { Check, Undo2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { DayField } from "@/components/day-field";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { goalCelebration } from "@/lib/motivation/milestones";
import { isSameForm } from "@/lib/form";
import {
	draftFromGoal,
	emptyGoalDraft,
	validateGoalDraft,
	type GoalDraft,
	type GoalField,
} from "@/lib/goals/draft";
import {
	HORIZON_LABELS,
	HORIZONS,
	NOTE_MAX,
	TARGET_KIND_LABELS,
	TARGET_KINDS,
	TITLE_MAX,
	type GoalHorizon,
} from "@/lib/goals/target";
import { addDays, dayKeyOf } from "@/lib/journal/dates";
import type {
	CriterionAggregate,
	CriterionComparator,
	SessionMeasure,
} from "@/lib/pathway/model";
import {
	useDeleteGoal,
	usePlanView,
	useSaveGoal,
	useSetGoalAchieved,
	useGoals,
} from "@/lib/queries/plans";
import type { GoalRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import type { Json } from "@/types/database";

const AGGREGATES: { value: CriterionAggregate; label: string }[] = [
	{ value: "average", label: "Moyenne" },
	{ value: "matching_days", label: "Jours au seuil" },
	{ value: "sum", label: "Total" },
	{ value: "min", label: "Plus basse" },
	{ value: "max", label: "Plus haute" },
];

const COMPARATORS: { value: CriterionComparator; label: string }[] = [
	{ value: "lte", label: "Au plus" },
	{ value: "gte", label: "Au moins" },
];

const MEASURES: { value: SessionMeasure; label: string }[] = [
	{ value: "sessions", label: "Séances" },
	{ value: "active_days", label: "Jours avec séance" },
	{ value: "adherence", label: "Assiduité (%)" },
];

const KIND_HELP = {
	manual: "Tu le coches toi-même quand c’est fait ; l’app ne le coche jamais.",
	indicator: "L’app montre où en est un indicateur de ton journal.",
	sessions: "L’app compte tes séances, tes jours avec séance ou ton assiduité.",
	stage: "L’app suit une étape d’un parcours.",
	performance: "Ce type d’objectif n’est pas encore suivi par l’app.",
};

type Named = { id: string; name: string };

function Choices<T extends string | null>(props: {
	options: { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<View className="flex-row flex-wrap gap-2">
			{props.options.map((option) => (
				<Chip
					key={option.value ?? "none"}
					label={option.label}
					isSelected={props.value === option.value}
					onPress={() => props.onChange(option.value)}
				/>
			))}
		</View>
	);
}

function NumberField(props: {
	label: string;
	value: string;
	placeholder?: string;
	isInvalid: boolean;
	onChange: (value: string) => void;
}) {
	return (
		<View className="flex-1">
			<Text className="mb-1 text-xs text-muted">{props.label}</Text>
			<Input
				variant="secondary"
				isInvalid={props.isInvalid}
				value={props.value}
				onChangeText={props.onChange}
				keyboardType="numbers-and-punctuation"
				placeholder={props.placeholder}
			/>
		</View>
	);
}

function GoalForm(props: {
	id: string;
	planId: string;
	goal: GoalRow | null;
	initial: GoalDraft;
	position: number;
	indicators: Named[];
	pathways: (Named & { stages: Named[] })[];
	days: Named[];
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const saveGoal = useSaveGoal();
	const setAchieved = useSetGoalAchieved();
	const deleteGoal = useDeleteGoal();
	const [draft, setDraft] = useState(props.initial);
	const [submitted, setSubmitted] = useState(false);
	const scroll = useFormScroll();

	const existing = props.goal;
	const isDirty = !isSameForm(draft, props.initial);
	const guard = useUnsavedChangesGuard(isDirty);
	const checked = submitted ? validateGoalDraft(draft) : null;
	const errorFor = (field: GoalField) =>
		checked && !checked.ok && checked.field === field ? checked.message : null;
	const set = (changes: Partial<GoalDraft>) =>
		setDraft({ ...draft, ...changes });
	const today = dayKeyOf(new Date());
	const fail = (fallback: string) => (error: unknown) =>
		Alert.alert(
			"Erreur",
			(error as { code?: string } | null)?.code === "23505"
				? "Un autre objectif de ce plan porte déjà ce titre."
				: errorMessage(error, fallback),
		);

	const save = () => {
		if (saveGoal.isPending) return;
		const result = validateGoalDraft(draft);
		if (!result.ok) {
			setSubmitted(true);
			scroll.reveal(result.field);
			return;
		}
		saveGoal.mutate(
			{
				id: props.id,
				plan_id: props.planId,
				position: existing?.position ?? props.position,
				...result.values,
				// The app does not edit a reserved target: it keeps what an import wrote
				target_config:
					existing?.target_kind === "performance" &&
					result.values.target_kind === "performance"
						? existing.target_config
						: (result.values.target_config as Json),
			},
			{
				onSuccess: () => guard.leave(() => router.back()),
				onError: fail("Impossible d’enregistrer l’objectif."),
			},
		);
	};

	const toggleAchieved = () => {
		if (!existing) return;
		setAchieved.mutate(
			{
				id: existing.id,
				achievedAt: existing.achieved_at ? null : new Date().toISOString(),
			},
			{
				onSuccess: () => {
					const leave = () => guard.leave(() => router.back());
					if (existing.achieved_at) {
						leave();
						return;
					}
					// A goal achieved is a milestone, celebrated soberly
					Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
					const alert = goalCelebration(existing.title);
					Alert.alert(alert.title, alert.message, [
						{ text: "OK", onPress: leave },
					]);
				},
				onError: fail("Impossible d’enregistrer."),
			},
		);
	};

	const confirmDelete = () => {
		if (!existing) return;
		Alert.alert(`Supprimer « ${existing.title} » ?`, undefined, [
			{ text: "Annuler", style: "cancel" },
			{
				text: "Supprimer",
				style: "destructive",
				onPress: () =>
					deleteGoal.mutate(existing.id, {
						onSuccess: () => guard.leave(() => router.back()),
						onError: fail("Impossible de supprimer l’objectif."),
					}),
			},
		]);
	};

	const pathway =
		props.pathways.find((item) => item.id === draft.pathwayId) ?? null;
	const kinds =
		draft.kind === "performance"
			? [...TARGET_KINDS, "performance" as const]
			: TARGET_KINDS;

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				title={existing ? existing.title : "Nouvel objectif"}
				canSave={!existing || isDirty}
				isSaving={saveGoal.isPending}
				onSave={save}
				onCancel={() => router.back()}
			/>
			<View ref={scroll.field("title")} className="gap-2">
				<Text className="text-lg font-semibold">Objectif</Text>
				<Input
					ref={scroll.input("title")}
					isInvalid={errorFor("title") !== null}
					value={draft.title}
					onChangeText={(title) => set({ title })}
					placeholder="Ce que tu vises"
					maxLength={TITLE_MAX}
					autoFocus={!existing}
					returnKeyType="done"
				/>
				<FormError message={errorFor("title")} />
			</View>

			<View className="gap-2">
				<Text className="text-lg font-semibold">Échéance</Text>
				<Choices<GoalHorizon>
					options={HORIZONS.map((value) => ({
						value,
						label: HORIZON_LABELS[value],
					}))}
					value={draft.horizon}
					onChange={(horizon) => set({ horizon })}
				/>
				<View className="flex-row items-center justify-between gap-4">
					<Text className="flex-1 text-base">Une date visée</Text>
					<Host matchContents>
						<Switch
							value={draft.targetDate !== null}
							onValueChange={(on) =>
								set({ targetDate: on ? addDays(today, 28) : null })
							}
						/>
					</Host>
				</View>
				{draft.targetDate !== null && (
					<DayField
						label="D’ici le"
						value={draft.targetDate}
						onChange={(targetDate) => set({ targetDate })}
					/>
				)}
				<Text className="text-sm text-muted">
					La date est affichée ; elle ne décide de rien.
				</Text>
			</View>

			<View ref={scroll.field("indicator")} className="gap-2">
				<Text className="text-lg font-semibold">Suivi</Text>
				<Choices
					options={kinds.map((value) => ({
						value,
						label: TARGET_KIND_LABELS[value],
					}))}
					value={draft.kind}
					onChange={(kind) => set({ kind })}
				/>
				<Text className="text-sm text-muted">{KIND_HELP[draft.kind]}</Text>
			</View>

			{draft.kind === "indicator" && (
				<View className="gap-3">
					{props.indicators.length === 0 ? (
						<Text className="text-muted">
							Aucun indicateur dans ce plan : crée-en un dans Réglages →
							Indicateurs.
						</Text>
					) : (
						<Choices<string | null>
							options={props.indicators.map((item) => ({
								value: item.id,
								label: item.name,
							}))}
							value={draft.indicatorId}
							onChange={(indicatorId) => set({ indicatorId })}
						/>
					)}
					<FormError message={errorFor("indicator")} />
					<Choices
						options={AGGREGATES}
						value={draft.aggregate}
						onChange={(aggregate) => set({ aggregate })}
					/>
					<Choices
						options={COMPARATORS}
						value={draft.comparator}
						onChange={(comparator) => set({ comparator })}
					/>
					<View ref={scroll.field("threshold")} className="flex-row gap-2">
						<NumberField
							label="Seuil"
							value={draft.threshold}
							isInvalid={errorFor("threshold") !== null}
							onChange={(threshold) => set({ threshold })}
						/>
						<NumberField
							label="Sur (jours)"
							value={draft.windowDays}
							placeholder="7"
							isInvalid={errorFor("windowDays") !== null}
							onChange={(windowDays) => set({ windowDays })}
						/>
						{draft.aggregate === "matching_days" && (
							<NumberField
								label="Jours au seuil"
								value={draft.countMin}
								isInvalid={errorFor("countMin") !== null}
								onChange={(countMin) => set({ countMin })}
							/>
						)}
					</View>
					<FormError
						message={
							errorFor("threshold") ??
							errorFor("windowDays") ??
							errorFor("countMin") ??
							errorFor("minEntries")
						}
					/>
				</View>
			)}

			{draft.kind === "sessions" && (
				<View ref={scroll.field("countMin")} className="gap-3">
					<Choices
						options={MEASURES}
						value={draft.sessionMeasure}
						onChange={(sessionMeasure) => set({ sessionMeasure })}
					/>
					<View className="flex-row gap-2">
						<NumberField
							label={
								draft.sessionMeasure === "adherence"
									? "Au moins (%)"
									: "Au moins"
							}
							value={draft.countMin}
							isInvalid={errorFor("countMin") !== null}
							onChange={(countMin) => set({ countMin })}
						/>
						<NumberField
							label="Sur (jours)"
							value={draft.windowDays}
							placeholder="Depuis le début"
							isInvalid={errorFor("windowDays") !== null}
							onChange={(windowDays) => set({ windowDays })}
						/>
					</View>
					<FormError message={errorFor("countMin") ?? errorFor("windowDays")} />
					{props.days.length > 0 && (
						<Choices<string | null>
							options={[
								{ value: null, label: "Tous les jours du plan" },
								...props.days.map((day) => ({
									value: day.id,
									label: day.name,
								})),
							]}
							value={draft.programDayId}
							onChange={(programDayId) => set({ programDayId })}
						/>
					)}
				</View>
			)}

			{draft.kind === "stage" && (
				<View ref={scroll.field("stage")} className="gap-3">
					{props.pathways.length === 0 ? (
						<Text className="text-muted">Aucun parcours dans ce plan.</Text>
					) : (
						<Choices<string | null>
							options={props.pathways.map((item) => ({
								value: item.id,
								label: item.name,
							}))}
							value={draft.pathwayId}
							onChange={(pathwayId) => set({ pathwayId, stageId: null })}
						/>
					)}
					{pathway && (
						<Choices<string | null>
							options={pathway.stages.map((stage) => ({
								value: stage.id,
								label: stage.name,
							}))}
							value={draft.stageId}
							onChange={(stageId) => set({ stageId })}
						/>
					)}
					<FormError message={errorFor("stage")} />
				</View>
			)}

			<View ref={scroll.field("note")} className="gap-2">
				<Text className="text-lg font-semibold">Note</Text>
				<TextArea
					value={draft.note}
					onChangeText={(note) => set({ note })}
					placeholder="Facultatif"
					maxLength={NOTE_MAX}
				/>
				<FormError message={errorFor("note")} />
			</View>

			{existing && (
				<View className="gap-2">
					<Button
						variant="secondary"
						isDisabled={setAchieved.isPending}
						onPress={toggleAchieved}
					>
						{existing.achieved_at ? (
							<Undo2 size={16} color={colors.foreground} />
						) : (
							<Check size={16} color={colors.foreground} />
						)}
						<Button.Label>
							{existing.achieved_at ? "Pas encore atteint" : "C’est atteint"}
						</Button.Label>
					</Button>
					<Button
						variant="danger-soft"
						isDisabled={deleteGoal.isPending}
						onPress={confirmDelete}
					>
						<Button.Label>Supprimer l’objectif</Button.Label>
					</Button>
				</View>
			)}
		</FormScreen>
	);
}

// Creates a goal of the active plan (`/goal-edit/new?horizon=short`) or edits one
export default function GoalEditScreen() {
	const params = useLocalSearchParams<{ id: string; horizon?: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const plan = usePlanView();
	const goals = useGoals();
	// A new goal gets its id now: saving twice writes the same goal
	const [newId] = useState(() => randomUUID());

	if (plan.isLoading || goals.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator color={colors.mutedForeground} />
			</View>
		);
	}
	const isNew = params.id === "new";
	const id = isNew ? newId : params.id;
	const existing = (goals.data ?? []).find((goal) => goal.id === id) ?? null;
	const planId = existing?.plan_id ?? plan.view.id;
	if (!planId || (!isNew && !existing)) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					{plan.error || goals.error
						? errorMessage(
								plan.error ?? goals.error,
								"Impossible de charger l’objectif.",
							)
						: planId
							? "Cet objectif n’existe plus."
							: "Crée d’abord ton plan."}
				</Text>
			</View>
		);
	}
	const horizon = HORIZONS.find((value) => value === params.horizon) ?? "short";
	const view = plan.view;
	const pathways = [view.mainPathway, ...view.tracks].filter(
		(item) => item !== null,
	);
	return (
		<GoalForm
			// Once a new goal is saved, it is edited as an existing one
			key={`${id}:${existing?.updated_at ?? "new"}`}
			id={id}
			planId={planId}
			goal={existing}
			initial={existing ? draftFromGoal(existing) : emptyGoalDraft(horizon)}
			position={
				(goals.data ?? []).filter(
					(goal) => goal.plan_id === planId && goal.horizon === horizon,
				).length
			}
			indicators={view.indicators}
			pathways={pathways}
			days={view.programs.flatMap((program) => program.program_days)}
		/>
	);
}
