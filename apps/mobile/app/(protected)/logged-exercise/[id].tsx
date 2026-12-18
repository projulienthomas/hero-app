import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import { InfoIcon, Trash2, XIcon } from "lucide-react-native";
import { useRef, useState } from "react";
import {
	Alert,
	RefreshControl,
	ScrollView,
	type ScrollViewInstance,
	TouchableOpacity,
	View,
} from "react-native";

import { Chip } from "@/components/chip";
import { FeelPicker, type FeelValue } from "@/components/feel-picker";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, EditHeader, FormHeader } from "@/components/form-header";
import { FormError } from "@/components/form-error";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { formatNumber } from "@/lib/journal/values";
import { loadLabel } from "@/lib/load-format";
import { isSameForm } from "@/lib/form";
import {
	applyEditedSets,
	COUNT_MAX_LENGTH,
	LOAD_MAX_LENGTH,
	readTypedSets,
	type TypedSetsProblem,
} from "@/lib/logged-sets";
import { isLibraryMovement } from "@/lib/movement-library";
import type { StoredTargetReason } from "@/lib/progression/engine";
import {
	useDeleteExercise,
	useLoggedExercise,
	useSaveExercise,
} from "@/lib/queries/exercises";
import { useMovements } from "@/lib/queries/movements";
import {
	hasNoLoad,
	setsToArrays,
	type LoggedExerciseWithSession,
	type Movement,
	type SetKind,
} from "@/lib/queries/types";
import { feelText, feelToSave, readFeel } from "@/lib/session/feel";
import {
	exceededText,
	readTolerance,
	toleranceStatus,
} from "@/lib/session/tolerance";
import { useThemeColors } from "@/lib/theme";

type FormSet = { count: string; weight: string };
type FormState = { movementId: string; sets: FormSet[]; comment: string };

// One row per working set, however many were logged (a unilateral pair is one row, see setsToArrays)
function formFromExercise(exercise: LoggedExerciseWithSession): FormState {
	const { reps, weights } = setsToArrays(exercise.logged_sets);
	const sets: FormSet[] = reps.map((count, i) => ({
		count: count.toString(),
		weight: weights[i] !== undefined ? formatNumber(weights[i]) : "",
	}));
	return {
		movementId: exercise.movement_id,
		sets: sets.length > 0 ? sets : [{ count: "", weight: "" }],
		comment: exercise.comment || "",
	};
}

function sessionDate(exercise: LoggedExerciseWithSession) {
	return exercise.sessions
		? new Date(exercise.sessions.date_session).toLocaleDateString("fr-FR")
		: null;
}

// The movement's own advice, above the sets
function MovementNotes(props: { notes: string }) {
	const themeColors = useThemeColors();
	return (
		<View className="flex-row items-center gap-2 rounded-lg bg-accent-soft p-4">
			<InfoIcon size={15} color={themeColors.brand} />
			<Text className="flex-1 text-sm text-accent-soft-foreground">
				{props.notes}
			</Text>
		</View>
	);
}

// The edit form of a logged exercise (`logged-exercise/[id]?edit=1`, a modal): its movement, its working
// sets, its effort and feel (the answer about the next day comes here) and its note. Warm-ups,
// finishers, sides and targets are kept as they were.
function ExerciseForm(props: {
	exercise: LoggedExerciseWithSession;
	movements: Movement[];
}) {
	const router = useRouter();
	const themeColors = useThemeColors();
	const saveExercise = useSaveExercise();
	const initial = formFromExercise(props.exercise);
	const [formState, setFormState] = useState<FormState>(initial);
	const initialFeel: FeelValue = {
		effort: props.exercise.effort,
		feel: readFeel(props.exercise.feel),
	};
	const [feelValue, setFeelValue] = useState<FeelValue>(initialFeel);
	// The value refused on save, shown under its row until that row is edited
	const [problem, setProblem] = useState<TypedSetsProblem | null>(null);
	const scroll = useFormScroll();
	const chipsRef = useRef<ScrollViewInstance>(null);
	const hasScrolledToChip = useRef(false);

	const isSaving = saveExercise.isPending;
	const isDirty =
		!isSameForm(formState, initial) || !isSameForm(feelValue, initialFeel);
	const guard = useUnsavedChangesGuard(isDirty);
	const movement =
		props.movements.find((m) => m.id === formState.movementId) ??
		props.exercise.movement;
	const isTimed = movement.measure === "duration";
	// Done without a load (also once the movement is switched to one): no load field, sets saved at 0 kg
	const noLoad = hasNoLoad(movement);
	// Saving needs one set with its reps (or seconds): to remove the exercise, delete it
	const hasASet =
		readTypedSets(formState.sets, noLoad, movement.measure).performed > 0;

	const setSet = (index: number, field: keyof FormSet, value: string) => {
		if (problem?.row === index) setProblem(null);
		setFormState({
			...formState,
			sets: formState.sets.map((set, i) =>
				i === index ? { ...set, [field]: value } : set,
			),
		});
	};

	// A new set starts at the last set's weight
	const addSet = () =>
		setFormState({
			...formState,
			sets: [
				...formState.sets,
				{ count: "", weight: formState.sets.at(-1)?.weight ?? "" },
			],
		});

	const removeSet = (index: number) => {
		setProblem(null);
		setFormState({
			...formState,
			sets: formState.sets.filter((_, i) => i !== index),
		});
	};

	const handleSave = () => {
		if (isSaving) return;
		// The values as loaded are kept as they are, even outside the limits (imported or older rows)
		const typed = readTypedSets(
			formState.sets,
			noLoad,
			movement.measure,
			initial.sets,
		);
		if (typed.problem !== null) {
			setProblem(typed.problem);
			scroll.reveal(`${typed.problem.row}:${typed.problem.field}`);
			return;
		}
		// The edit only touches working sets: warm-ups, finishers, sides and targets are kept; a row
		// left without reps (or seconds) is not a set and is dropped
		const sets = applyEditedSets(
			props.exercise.logged_sets,
			typed.sets,
			movement.measure,
		).map((set) => ({
			weight: set.weight,
			reps: set.reps,
			kind: set.kind as SetKind,
			side: set.side,
			duration_seconds: set.duration_seconds,
			// What a set recorded besides its load and reps survives an edit
			hold_seconds: set.hold_seconds ?? null,
			distance_m: set.distance_m ?? null,
			effort: set.effort ?? null,
			completed_at: set.completed_at ?? undefined,
			target_weight: set.target_weight ?? null,
			target_rep_min: set.target_rep_min ?? null,
			target_rep_max: set.target_rep_max ?? null,
			target_reason: (set.target_reason ?? null) as StoredTargetReason | null,
		}));

		saveExercise.mutate(
			{
				id: props.exercise.id,
				movementId: movement.id,
				comment: formState.comment,
				// Left out (null), the stored effort and feel are kept
				effort: feelValue.effort,
				feel: feelToSave(feelValue.feel),
				sets,
			},
			{
				onSuccess: () => guard.leave(() => router.back()),
				// The edited values stay in the form so the user can retry
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer l’exercice."),
					),
			},
		);
	};

	const date = sessionDate(props.exercise);

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				canSave={isDirty && hasASet}
				isSaving={isSaving}
				onSave={handleSave}
				onCancel={() => router.back()}
			/>
			<View>
				<Text className="text-2xl font-semibold">{movement.name}</Text>
				{date && <Text className="text-sm text-muted">Séance du {date}</Text>}
			</View>

			<View className="gap-2">
				<Text className="text-sm font-medium">Exercice</Text>
				<ScrollView
					ref={chipsRef}
					horizontal
					showsHorizontalScrollIndicator={false}
					keyboardShouldPersistTaps="handled"
				>
					<View className="flex-row gap-2">
						{props.movements.map((m) => (
							<View
								key={m.id}
								// The logged movement's chip is scrolled into view when the form opens
								onLayout={(event) => {
									if (
										m.id !== props.exercise.movement_id ||
										hasScrolledToChip.current
									)
										return;
									hasScrolledToChip.current = true;
									chipsRef.current?.scrollTo({
										x: Math.max(0, event.nativeEvent.layout.x - 16),
										animated: false,
									});
								}}
							>
								<Chip
									label={m.name}
									isSelected={m.id === formState.movementId}
									onPress={() =>
										setFormState({ ...formState, movementId: m.id })
									}
								/>
							</View>
						))}
					</View>
				</ScrollView>
			</View>

			{movement.notes && <MovementNotes notes={movement.notes} />}

			<View className="gap-4">
				<Text className="text-xl font-semibold">Séries</Text>
				{formState.sets.map((set, index) => (
					<View
						key={index}
						ref={scroll.field(`${index}:count`, `${index}:weight`)}
						className="gap-3 rounded-lg bg-surface p-4"
					>
						<View className="flex-row items-center justify-between">
							<Text className="text-sm font-medium">Série {index + 1}</Text>
							{formState.sets.length > 1 && (
								<TouchableOpacity
									onPress={() => removeSet(index)}
									accessibilityRole="button"
									accessibilityLabel={`Retirer la série ${index + 1}`}
									hitSlop={8}
								>
									<XIcon size={16} color={themeColors.mutedForeground} />
								</TouchableOpacity>
							)}
						</View>
						<View className="flex-row gap-3">
							<View className="flex-1 gap-1">
								<Text className="text-xs text-muted">
									{isTimed ? "Secondes" : "Répétitions"}
								</Text>
								<Input
									ref={scroll.input(`${index}:count`)}
									isInvalid={
										problem?.row === index && problem.field === "count"
									}
									value={set.count}
									onChangeText={(value) => setSet(index, "count", value)}
									placeholder="0"
									keyboardType="number-pad"
									maxLength={COUNT_MAX_LENGTH}
									className="text-center"
								/>
							</View>
							{!noLoad && (
								<View className="flex-1 gap-1">
									<Text className="text-xs text-muted">Charge (kg)</Text>
									<Input
										ref={scroll.input(`${index}:weight`)}
										isInvalid={
											problem?.row === index && problem.field === "weight"
										}
										value={set.weight}
										onChangeText={(value) => setSet(index, "weight", value)}
										placeholder="0"
										keyboardType="decimal-pad"
										maxLength={LOAD_MAX_LENGTH}
										className="text-center"
									/>
								</View>
							)}
						</View>
						<FormError
							message={problem?.row === index ? problem.message : null}
						/>
					</View>
				))}
				<TouchableOpacity
					onPress={addSet}
					accessibilityRole="button"
					className="rounded-lg border border-dashed border-border p-4"
				>
					<Text className="text-center text-muted">+ Ajouter une série</Text>
				</TouchableOpacity>
			</View>

			<View className="gap-2">
				<Text className="text-xl font-semibold">Ressenti</Text>
				<FeelPicker
					value={feelValue}
					onChange={setFeelValue}
					showEffort
					tolerance={readTolerance(props.exercise.slot?.tolerance)}
				/>
			</View>

			<View className="gap-2">
				<Text className="text-xl font-semibold">Notes</Text>
				<TextArea
					value={formState.comment}
					onChangeText={(comment) => setFormState({ ...formState, comment })}
					placeholder="Une note sur cet exercice…"
					numberOfLines={4}
				/>
			</View>
		</FormScreen>
	);
}

// A logged exercise of a session: consulted here (a push), edited in a modal (`edit=1`) opened by
// « Modifier » in the header
export default function LoggedExerciseDetail() {
	const params = useLocalSearchParams<{ id: string; edit?: string }>();
	const router = useRouter();
	const themeColors = useThemeColors();
	const exerciseQuery = useLoggedExercise(params.id);
	const movementsQuery = useMovements();
	const deleteExercise = useDeleteExercise();
	const [refreshing, setRefreshing] = useState(false);

	const isEditing = params.edit === "1";
	const exercise = exerciseQuery.data ?? null;

	const onRefresh = async () => {
		setRefreshing(true);
		await exerciseQuery.refetch();
		setRefreshing(false);
	};

	const handleDelete = () => {
		if (!exercise) return;
		Alert.alert(
			"Supprimer l’exercice ?",
			"Ses séries et sa note sont supprimées de la séance. Action irréversible.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteExercise.mutate(exercise.id, {
							// Back to the screen that opened it (the session), not a new copy of it
							onSuccess: () => router.back(),
							onError: (error) =>
								Alert.alert(
									"Erreur",
									errorMessage(error, "Impossible de supprimer l’exercice."),
								),
						}),
				},
			],
		);
	};

	const state = {
		isLoading: exerciseQuery.isLoading,
		error:
			!exerciseQuery.isLoading &&
			!exercise &&
			errorMessage(exerciseQuery.error, "Exercice introuvable."),
		onRetry: () => exerciseQuery.refetch(),
	};

	if (isEditing) {
		if (!exercise || movementsQuery.isLoading) {
			return (
				<>
					<CloseHeader onClose={() => router.back()} />
					<Screen state={exercise ? { isLoading: true } : state} />
				</>
			);
		}
		// The user's movements and the one logged: the library is picked from when doing an exercise
		const movements = (movementsQuery.data ?? []).filter(
			(m) => !isLibraryMovement(m) || m.id === exercise.movement_id,
		);
		return (
			<ExerciseForm
				key={exercise.id}
				exercise={exercise}
				movements={movements}
			/>
		);
	}

	if (!exercise) return <Screen state={state} />;

	const { reps, weights } = setsToArrays(exercise.logged_sets);
	const movement = exercise.movement;
	const date = sessionDate(exercise);
	const feel = feelText(exercise.feel);
	const tolerance = readTolerance(exercise.slot?.tolerance);
	const exceeded = toleranceStatus(tolerance, exercise.feel) === "exceeded";

	return (
		<Screen
			refreshControl={
				<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
			}
			contentContainerClassName="gap-6"
		>
			<EditHeader
				onEdit={() =>
					router.push({
						pathname: "/logged-exercise/[id]",
						params: { id: exercise.id, edit: "1" },
					})
				}
				isDisabled={deleteExercise.isPending}
			/>
			<View>
				<Text className="text-2xl font-semibold">{movement.name}</Text>
				{date && <Text className="text-sm text-muted">Séance du {date}</Text>}
			</View>

			{movement.notes && <MovementNotes notes={movement.notes} />}

			<View className="gap-4">
				<Text className="text-xl font-semibold">Séries</Text>
				<View className="w-full flex-row flex-wrap gap-2">
					{reps.map((rep, index) => {
						// Bodyweight sets have 0 kg: only empty sets are hidden
						if (rep <= 0 || weights[index] < 0) return null;
						return (
							<View
								key={index}
								className="min-w-[22%] flex-1 rounded-lg bg-surface px-3 py-2"
							>
								<Text className="text-xs font-medium">Série {index + 1}</Text>
								<Text className="text-sm font-semibold">
									{rep} {movement.measure === "duration" ? "s" : "reps"}
								</Text>
								{loadLabel(weights[index], movement.load_type) && (
									<Text className="text-xs text-muted">
										{loadLabel(weights[index], movement.load_type)}
									</Text>
								)}
							</View>
						);
					})}
				</View>
			</View>

			{(feel || exceeded) && (
				<View className="gap-2">
					<Text className="text-xl font-semibold">Ressenti</Text>
					{feel && (
						<View className="rounded-lg bg-surface p-4">
							<Text className="text-sm">{feel}</Text>
						</View>
					)}
					{exceeded && (
						<View className="rounded-lg border border-danger bg-danger/10 p-3">
							<Text className="text-sm">{exceededText(tolerance)}</Text>
						</View>
					)}
				</View>
			)}

			<View className="gap-4">
				<Text className="text-xl font-semibold">Notes</Text>
				<View className="rounded-lg bg-surface p-4">
					<Text className="text-sm">{exercise.comment || "Aucune note."}</Text>
				</View>
			</View>

			<Button
				variant="danger-soft"
				onPress={handleDelete}
				isDisabled={deleteExercise.isPending}
			>
				<Trash2 size={16} color={themeColors.destructive} />
				<Button.Label>Supprimer l’exercice</Button.Label>
			</Button>
		</Screen>
	);
}
