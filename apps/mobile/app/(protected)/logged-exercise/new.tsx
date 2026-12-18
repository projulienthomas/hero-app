import { format } from "date-fns";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import {
	AlignJustifyIcon,
	ArrowDownIcon,
	ArrowUpIcon,
	CheckIcon,
	EditIcon,
	HistoryIcon,
	InfoIcon,
	StarIcon,
	XIcon,
} from "lucide-react-native";
import { useState } from "react";
import {
	ActivityIndicator,
	Alert,
	Keyboard,
	Pressable,
	TouchableOpacity,
	View,
} from "react-native";

import { errorMessage } from "@/lib/errors";
import { formatNumber } from "@/lib/journal/values";
import {
	COUNT_MAX_LENGTH,
	LOAD_MAX_LENGTH,
	lastPerformedSets,
	parseSetNumber,
	readTypedSets,
	type TypedSetsProblem,
} from "@/lib/logged-sets";
import { FormError } from "@/components/form-error";
import { useFormScroll } from "@/components/form-screen";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { FormHeader } from "@/components/form-header";
import { TimerCompact } from "@/components/timer-compact";
import { MovementPicker } from "@/components/movement-picker";
import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import {
	useRecentPerformances,
	useSaveExercise,
} from "@/lib/queries/exercises";
import {
	slotWithMovementSettings,
	withMovementSettings,
} from "@/lib/movement-settings";
import { useMovementSettings, useMovements } from "@/lib/queries/movements";
import { useProgram } from "@/lib/queries/programs";
import { useSession } from "@/lib/queries/sessions";
import { hasNoLoad, prescriptionLabels, type Slot } from "@/lib/queries/types";
import { performanceHistory } from "@/lib/progression/history";
import { stagnationSentence } from "@/lib/progression/reason-text";
import { targetsFor } from "@/lib/progression/slot-targets";
import { fitTargets } from "@/lib/equipment/loads";
import { prescriptionTemplate } from "@/lib/equipment/template";
import { alternativeDone, slotWithVariantDose } from "@/lib/equipment/variant";
import { usePlaces } from "@/lib/queries/places";
import { useThemeColors } from "@/lib/theme";
import { NEW_TROPHY_TITLE, trophyTitle } from "@/lib/trophies";
import { cn } from "@/lib/utils";

// Fixed height: the picker can list more movements than fit on screen
const PICKER_SNAP_POINTS = ["90%"];

const DEFAULT_REST_SECONDS = 90;

function CheckboxComponent(props: { isChecked: boolean; onPress: () => void }) {
	const themeColors = useThemeColors();
	return (
		<TouchableOpacity
			onPress={props.onPress}
			accessibilityRole="checkbox"
			accessibilityState={{ checked: props.isChecked }}
			accessibilityLabel="Série faite"
			className={cn(
				"h-8 w-8 rounded border-2 border-dashed",
				props.isChecked ? "border-accent bg-accent" : "border-muted",
			)}
		>
			{props.isChecked && (
				<View className="flex-1 items-center justify-center">
					<CheckIcon
						size={20}
						color={themeColors.accentForeground}
						strokeWidth={4}
					/>
				</View>
			)}
		</TouchableOpacity>
	);
}

type SetDraft = { reps: string; weight: string; done: boolean };

// Logs an exercise of a session, as a modal that a swipe never closes: « Annuler » (with the question
// once something is typed) or « Enregistrer », which goes back to the session
export default function NewLoggedExercise() {
	const router = useRouter();
	const themeColors = useThemeColors();
	const params = useLocalSearchParams<{
		sessionId: string;
		movementId?: string;
		slotId?: string;
	}>();
	const sessionId = params.sessionId;

	const sessionQuery = useSession(sessionId);
	const programQuery = useProgram(
		sessionQuery.data?.program_day?.program_id ?? null,
	);
	const movementsQuery = useMovements();
	const settingsQuery = useMovementSettings();
	const placesQuery = usePlaces();
	const saveExercise = useSaveExercise();
	const [pickedMovementId, setPickedMovementId] = useState<string | null>(
		params.movementId ?? null,
	);
	const [isPickerOpen, setIsPickerOpen] = useState(false);

	const day =
		programQuery.data?.program_days.find(
			(d) => d.id === sessionQuery.data?.program_day_id,
		) ?? null;
	const allMovements = movementsQuery.data ?? [];
	const isLoadingMovements =
		sessionQuery.isLoading ||
		movementsQuery.isLoading ||
		programQuery.isLoading;
	const settings = settingsQuery.data ?? new Map();
	const pickedMovement = allMovements.find((m) => m.id === pickedMovementId);
	// With the user's settings for a library movement (load step)
	const movement = pickedMovement
		? withMovementSettings(pickedMovement, settings)
		: null;

	// The slot this exercise fills: the one passed by the session screen, else the day's slot that
	// uses or offers the movement
	const daySlot: Slot | null =
		day?.slots.find((s) => s.id === params.slotId) ??
		day?.slots.find(
			(s) =>
				s.movement_id === pickedMovementId ||
				s.alternatives.some((a) => a.movement.id === pickedMovementId),
		) ??
		null;
	// With the dose of the alternative done, when it has its own (ADR-0013)
	const slot = daySlot
		? slotWithVariantDose(
				slotWithMovementSettings(daySlot, settings),
				pickedMovementId,
				prescriptionTemplate(daySlot, movement ?? daySlot.movement),
			)
		: null;
	// Where the session is done: the targets take the loads its equipment allows
	const place =
		(placesQuery.data ?? []).find(
			(item) => item.id === sessionQuery.data?.place_id,
		) ?? null;

	// Movements of the day are pinned first in the picker (slot movements and their alternatives)
	const dayMovementIds = new Set(
		(day?.slots ?? []).flatMap((s) => [
			s.movement_id,
			...s.alternatives.map((a) => a.movement.id),
		]),
	);
	const dayMovements = allMovements.filter((m) => dayMovementIds.has(m.id));

	const performancesQuery = useRecentPerformances(movement?.id ?? null);
	const performances = performancesQuery.data ?? [];
	const lastPerformance = performances[0] ?? null;
	// Done sets only, as the targets count them: the n-th placeholder is the n-th target's last set
	const lastSets = lastPerformance
		? lastPerformedSets(lastPerformance.logged_sets).map((set) => ({
				reps: set.count,
				weight: set.weight,
			}))
		: [];
	const history = performanceHistory(performances);
	const targets = movement
		? fitTargets({
				targets: targetsFor(slot, movement, history),
				equipment: movement.equipment,
				place,
				lastWeights: (history[0] ?? []).map((set) => set.weight),
				startLoad: slot
					? alternativeDone(slot.alternatives, pickedMovementId)?.load_kg
					: null,
			})
		: [];
	const rangeLabels = slot ? prescriptionLabels(slot) : [];
	// Done without a load: no load column, the sets are logged at 0 kg
	const noLoad = movement ? hasNoLoad(movement) : false;
	const isLoading = saveExercise.isPending;

	const [showPrefillButton, setShowPrefillButton] = useState(false);
	const [sets, setSets] = useState<SetDraft[]>([]);
	const [comment, setComment] = useState("");
	// The value refused on save, shown under its row until that row is edited
	const [problem, setProblem] = useState<TypedSetsProblem | null>(null);
	const scroll = useFormScroll();

	// Something typed would be lost: the prefilled loads alone are not
	const isDirty =
		sets.some((set) => set.reps.trim() !== "" || set.done) ||
		comment.trim() !== "";
	const guard = useUnsavedChangesGuard(isDirty);
	// Nothing to log until a set has its reps (or seconds)
	const canSave =
		movement !== null &&
		readTypedSets(
			sets.map((s) => ({ count: s.reps, weight: s.weight })),
			noLoad,
			movement.measure,
		).performed > 0;

	// Prefill once per movement, slot and last performance: target loads, reps left to the lifter
	const prefillKey = movement
		? `${movement.id}:${slot?.id ?? "-"}:${lastPerformance?.id ?? "-"}`
		: null;
	const [prefilledFrom, setPrefilledFrom] = useState<string | null>(null);
	if (
		prefillKey &&
		prefillKey !== prefilledFrom &&
		!performancesQuery.isLoading
	) {
		setPrefilledFrom(prefillKey);
		setSets(
			targets.map((target) => ({
				reps: "",
				weight: target.weight !== null ? formatNumber(target.weight) : "",
				done: false,
			})),
		);
	}

	const updateSet = (index: number, changes: Partial<SetDraft>) => {
		if (problem?.row === index) setProblem(null);
		setSets((prev) =>
			prev.map((s, i) => (i === index ? { ...s, ...changes } : s)),
		);
		if (index === 0 && changes.weight !== undefined) {
			setShowPrefillButton(true);
		}
	};

	// The first set's load as typed, with a decimal comma when it reads as a number
	const firstWeight = sets[0]?.weight ?? "";
	const firstWeightLabel = Number.isNaN(parseSetNumber(firstWeight))
		? firstWeight
		: formatNumber(parseSetNumber(firstWeight));

	const handlePrefillWeights = () => {
		setSets((prev) =>
			prev.map((s) => ({ ...s, weight: prev[0]?.weight ?? "" })),
		);
		setShowPrefillButton(false);
	};

	const handleSubmit = () => {
		if (!movement || !sessionId || isLoading || !canSave) return;
		const typed = readTypedSets(
			sets.map((s) => ({ count: s.reps, weight: s.weight })),
			noLoad,
			movement.measure,
		);
		if (typed.problem !== null) {
			setProblem(typed.problem);
			scroll.reveal(`${typed.problem.row}:${typed.problem.field}`);
			return;
		}

		saveExercise.mutate(
			{
				movementId: movement.id,
				slotId: slot?.id ?? null,
				sessionId,
				comment,
				// A row left without reps (or seconds) is not a set; a timed movement's first column is seconds
				sets: typed.sets
					.filter((s) => s.count > 0)
					.map((s) =>
						movement.measure === "duration"
							? { reps: 0, duration_seconds: s.count, weight: s.weight }
							: { reps: s.count, weight: s.weight },
					),
			},
			{
				onSuccess: (result) => {
					// Back to the session this screen was opened from, not a new copy of it
					const goToSession = () =>
						guard.leave(() =>
							router.dismissTo({
								pathname: "/(protected)/session/[id]",
								params: { id: sessionId },
							}),
						);
					if (result.new_trophies.length > 0) {
						const names = result.new_trophies
							.map(
								(trophy) =>
									`${trophyTitle(trophy.trophy_type)} (${trophy.description})`,
							)
							.join("\n");
						Alert.alert(NEW_TROPHY_TITLE, names, [
							{ text: "OK", onPress: goToSession },
						]);
					} else {
						goToSession();
					}
				},
				// The form keeps its values so the user can retry
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer l’exercice."),
					),
			},
		);
	};

	const notes = [movement?.notes, slot?.note].filter(Boolean).join("\n");
	const hasCalibration =
		!noLoad && targets.some((t) => t.reason === "calibration");
	// Three sessions without progress: a lighter load, or the same target where a lighter one makes no sense
	const stagnation = stagnationSentence(
		targets.some((t) => t.reason === "deload")
			? "deload"
			: targets.some((t) => t.reason === "stalled")
				? "stalled"
				: null,
		movement?.measure ?? "reps",
	);

	return (
		<View className="flex-1 bg-background">
			<FormHeader
				canSave={canSave}
				isSaving={isLoading}
				onSave={handleSubmit}
				onCancel={() => router.back()}
			/>
			<Screen keyboard form={scroll}>
				{/* Movement selection */}
				<View className="mb-4">
					{isLoadingMovements ? (
						<View className="bg-default/30 rounded-lg p-4">
							<ActivityIndicator size="small" />
						</View>
					) : allMovements.length === 0 ? (
						<View className="bg-default/30 rounded-lg p-4">
							<Text className="text-muted text-center">
								Crée d’abord un exercice dans « Mes exercices ».
							</Text>
						</View>
					) : (
						<Pressable
							onPress={() => setIsPickerOpen(true)}
							accessibilityRole="button"
							accessibilityLabel={
								movement
									? `Exercice : ${movement.name}`
									: "Choisir un exercice"
							}
							accessibilityHint="Ouvre la liste des exercices"
							className="flex-row items-center w-full bg-default rounded-md justify-between p-4"
						>
							<Text className="text-foreground">
								{movement ? movement.name : "Choisir un exercice"}
							</Text>
							<AlignJustifyIcon
								size={20}
								color={themeColors.foreground}
								strokeWidth={1.5}
							/>
						</Pressable>
					)}
				</View>

				{/* Last performance date */}
				{lastPerformance?.sessions?.date_session && (
					<View className="flex-row items-center justify-end gap-1 px-2 py-1 mb-3">
						<HistoryIcon size={14} color={themeColors.mutedForeground} />
						<Text className="text-sm text-muted">
							{format(
								new Date(lastPerformance.sessions.date_session),
								"dd/MM/yyyy",
							)}
						</Text>
					</View>
				)}

				{/* Notes of the movement and the slot */}
				{notes.length > 0 && (
					<View className="bg-accent-soft rounded-lg p-4 mb-5 flex-row items-start gap-2">
						<InfoIcon size={16} color={themeColors.brand} />
						<Text className="text-sm text-accent-soft-foreground flex-1">
							{notes}
						</Text>
					</View>
				)}

				{movement && (
					<TimerCompact
						durationSeconds={slot?.rest_seconds ?? DEFAULT_REST_SECONDS}
					/>
				)}

				{movement && hasCalibration && (
					<Text className="text-sm text-muted mb-3">
						Première fois sur cet exercice : trouve ta charge en partant léger.
					</Text>
				)}

				{movement && stagnation && (
					<Text className="text-sm text-muted mb-3">{stagnation}</Text>
				)}

				{/* Sets form */}
				{movement && (
					<View>
						{showPrefillButton && (
							<View className="flex-row gap-2 mb-2">
								<Button
									variant="outline"
									onPress={handlePrefillWeights}
									className="flex-1"
								>
									<StarIcon size={16} color={themeColors.mutedForeground} />
									<Button.Label>
										Toutes les séries à {firstWeightLabel} kg
									</Button.Label>
								</Button>
								<Button
									variant="outline"
									isIconOnly
									onPress={() => setShowPrefillButton(false)}
								>
									<XIcon size={16} color={themeColors.mutedForeground} />
								</Button>
							</View>
						)}

						<View className="bg-surface rounded-card py-4 px-2 mb-5">
							<View className="flex-row justify-between gap-1 px-2 mb-2">
								<Text
									className="flex-1 max-w-[25%] text-sm text-muted text-center"
									numberOfLines={1}
									maxFontSizeMultiplier={1.3}
								>
									{movement?.measure === "duration" ? "Sec" : "Reps"}
								</Text>
								{!noLoad && (
									<Text
										className="flex-1 max-w-[35%] text-sm text-muted text-center"
										numberOfLines={1}
										maxFontSizeMultiplier={1.3}
									>
										KG
									</Text>
								)}
								<Text
									className="flex-1 max-w-[20%] text-sm text-muted text-center"
									numberOfLines={1}
									// The longest header: it shrinks to fit its column rather than being cut
									adjustsFontSizeToFit
									maxFontSizeMultiplier={1.3}
								>
									Objectif
								</Text>
								<Text
									className="flex-1 max-w-[20%] text-sm text-muted text-center"
									numberOfLines={1}
									maxFontSizeMultiplier={1.3}
								>
									Série
								</Text>
							</View>
							{sets.map((set, index) => {
								const target = targets[index];
								return (
									<View
										key={index}
										ref={scroll.field(`${index}:count`, `${index}:weight`)}
										className="px-2 mb-1"
									>
										<View className="flex-row justify-between items-center gap-1">
											<View className="flex-1 max-w-[25%]">
												<Input
													ref={scroll.input(`${index}:count`)}
													isInvalid={
														problem?.row === index && problem.field === "count"
													}
													maxLength={COUNT_MAX_LENGTH}
													value={set.reps}
													onChangeText={(reps) => updateSet(index, { reps })}
													placeholder={lastSets[index]?.reps.toString() || "0"}
													keyboardType="number-pad"
													returnKeyType="done"
													blurOnSubmit
													onSubmitEditing={Keyboard.dismiss}
													className="min-h-12 text-center text-3xl font-semibold"
													// The big digits are already large: they keep their size so a load fits its column
													maxFontSizeMultiplier={1}
												/>
											</View>
											{!noLoad && (
												<View className="flex-1 max-w-[35%]">
													<Input
														ref={scroll.input(`${index}:weight`)}
														isInvalid={
															problem?.row === index &&
															problem.field === "weight"
														}
														maxLength={LOAD_MAX_LENGTH}
														value={set.weight}
														onChangeText={(weight) =>
															updateSet(index, { weight })
														}
														placeholder={
															lastSets[index]
																? formatNumber(lastSets[index].weight)
																: "0"
														}
														keyboardType="numeric"
														returnKeyType="done"
														blurOnSubmit
														onSubmitEditing={Keyboard.dismiss}
														className="min-h-12 text-center text-3xl font-semibold"
														// The big digits are already large: they keep their size so a load fits its column
														maxFontSizeMultiplier={1}
													/>
												</View>
											)}
											<View className="flex-1 max-w-[20%] min-h-12 flex-row items-center justify-center gap-1">
												<Text className="text-muted font-light">
													{rangeLabels[index] ?? "–"}
												</Text>
												{target?.reason === "increase" && (
													<ArrowUpIcon size={14} color={themeColors.brand} />
												)}
												{target?.reason === "deload" && (
													<ArrowDownIcon size={14} color={themeColors.brand} />
												)}
											</View>
											<View className="flex-1 max-w-[20%] min-h-12 items-center justify-center">
												<CheckboxComponent
													isChecked={set.done}
													onPress={() => updateSet(index, { done: !set.done })}
												/>
											</View>
										</View>
										<FormError
											message={problem?.row === index ? problem.message : null}
										/>
									</View>
								);
							})}

							<View className="flex-row flex-wrap justify-center gap-x-6 gap-y-2 mt-4">
								<TouchableOpacity
									accessibilityRole="button"
									accessibilityLabel="Ajouter une série"
									onPress={() =>
										setSets((prev) => [
											...prev,
											{
												reps: "",
												weight: prev.at(-1)?.weight ?? "",
												done: false,
											},
										])
									}
								>
									<Text className="text-xs italic text-muted">
										Ajouter une série ↓
									</Text>
								</TouchableOpacity>
								{sets.length > 1 && (
									<TouchableOpacity
										accessibilityRole="button"
										accessibilityLabel="Retirer une série"
										onPress={() => {
											setProblem(null);
											setSets((prev) => prev.slice(0, -1));
										}}
									>
										<Text className="text-xs italic text-muted">
											Retirer une série ↑
										</Text>
									</TouchableOpacity>
								)}
							</View>
						</View>

						{/* Notes */}
						<View className="bg-surface rounded-card p-4">
							<View className="flex-row items-center gap-2 mb-3">
								<EditIcon size={16} color={themeColors.mutedForeground} />
								<Text className="text-muted">Notes</Text>
								{lastPerformance?.comment && (
									<View className="w-2 h-2 bg-accent rounded-full" />
								)}
							</View>
							<TextArea
								value={comment}
								onChangeText={setComment}
								placeholder={
									lastPerformance?.comment
										? `Note précédente : ${lastPerformance.comment}`
										: "Note précédente : aucune."
								}
								maxLength={200}
								className="min-h-[80px]"
							/>
						</View>
					</View>
				)}
			</Screen>

			{/* Movement picker */}
			<Sheet
				isOpen={isPickerOpen}
				onClose={() => setIsPickerOpen(false)}
				snapPoints={PICKER_SNAP_POINTS}
			>
				<MovementPicker
					movements={allMovements}
					selectedId={pickedMovementId}
					onPick={(m) => {
						setPickedMovementId(m.id);
						setIsPickerOpen(false);
					}}
					pinned={
						day ? { title: day.name, movements: dayMovements } : undefined
					}
				/>
			</Sheet>
		</View>
	);
}
