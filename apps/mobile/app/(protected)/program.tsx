import { MenuView, type MenuAction } from "@expo/ui/community/menu";
import { useRouter } from "expo-router";
import {
	ChevronDown,
	ChevronUp,
	InfoIcon,
	Minus,
	PlusCircle,
	SlidersHorizontal,
	XIcon,
} from "lucide-react-native";
import { useRef, useState } from "react";
import {
	ActivityIndicator,
	Alert,
	ScrollView,
	TouchableOpacity,
	useWindowDimensions,
	View,
	type ScrollViewInstance,
} from "react-native";

import { errorMessage } from "@/lib/errors";
import { CuesSheet } from "@/components/cues-sheet";
import { DayCadenceCard } from "@/components/day-cadence-card";
import { DayModeCard } from "@/components/day-mode-card";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { FormHeader } from "@/components/form-header";
import { MovementPicker } from "@/components/movement-picker";
import { Screen } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { Button, Input, useToast } from "heroui-native";
import { Text } from "@/components/ui/text";
import { activeProgramFirst, currentPrograms } from "@/lib/program/rotation";
import { useMovements } from "@/lib/queries/movements";
import { useProfile } from "@/lib/queries/profile";
import {
	useArchiveProgram,
	useCreateProgram,
	useCreateProgramDay,
	useDeleteProgram,
	useDeleteProgramDay,
	useProgram,
	usePrograms,
	useRenameProgram,
	useRenameProgramDay,
	useReorderProgramDays,
	useSaveProgramDay,
	useSetActiveProgram,
	useUnarchiveProgram,
} from "@/lib/queries/programs";
import { hasCues } from "@/lib/program/cues";
import { slotDoseLine } from "@/lib/program/dose-text";
import {
	type Movement,
	type ProgramDay,
	type ProgramListItem,
} from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

// Fixed height: the picker can list more movements than fit on screen
const PICKER_SNAP_POINTS = ["90%"];

type MovementRef = Pick<Movement, "id" | "name">;

interface ExerciseProgram {
	/** Existing slot: keeps its set prescriptions when saved */
	slotId?: string;
	/** "3 × 8–12 · repos 1 min 30 s", for existing slots */
	summary?: string;
	/** The « Consignes » and the note of an existing slot */
	cues?: unknown;
	note?: string | null;
	movement: MovementRef;
	alternatives: MovementRef[];
	order: number;
}

// The programs and their days, edited in place (a push, not a modal): the exercises of the day shown are
// a draft saved with « Enregistrer » in the header; leaving or showing another day asks first.
// Names compared as the user reads them: case and surrounding spaces aside
const sameName = (a: string, b: string) =>
	a.trim().toLocaleLowerCase("fr") === b.trim().toLocaleLowerCase("fr");

export default function ProgramPage() {
	const themeColors = useThemeColors();
	const { toast } = useToast();
	// At large text sizes, an exercise's buttons go under its name instead of squeezing it
	const { fontScale } = useWindowDimensions();

	// The user's programs, the active one first, archived ones last. The one shown here is edited without
	// becoming active.
	const profileQuery = useProfile();
	const programsQuery = usePrograms();
	const activeProgramId = profileQuery.data?.active_program_id ?? null;
	const programs = activeProgramFirst(
		programsQuery.data ?? [],
		activeProgramId,
	);
	const [selectedProgramId, setSelectedProgramId] = useState<string | null>(
		null,
	);
	const programId =
		programs.find((p) => p.id === selectedProgramId)?.id ??
		activeProgramId ??
		programs[0]?.id ??
		null;
	const programQuery = useProgram(programId);
	const days = programQuery.data?.program_days ?? [];
	const [selectedDayId, setSelectedDayId] = useState<string | null>(null);
	const day = days.find((d) => d.id === selectedDayId) ?? days[0] ?? null;
	const movementsQuery = useMovements();
	const saveProgramMutation = useSaveProgramDay();
	const createDay = useCreateProgramDay();
	const renameDay = useRenameProgramDay();
	const reorderDays = useReorderProgramDays();
	const deleteDay = useDeleteProgramDay();
	const createProgram = useCreateProgram();
	const renameProgram = useRenameProgram();
	const deleteProgram = useDeleteProgram();
	const setActiveProgram = useSetActiveProgram();
	const archiveProgram = useArchiveProgram();
	const unarchiveProgram = useUnarchiveProgram();
	// Local draft, edited until saved
	const [exercises, setExercises] = useState<ExerciseProgram[]>([]);
	const [cuesOf, setCuesOf] = useState<ExerciseProgram | null>(null);
	const [targetExercise, setTargetExercise] = useState<number | null>(null);
	const [isPickerOpen, setIsPickerOpen] = useState(false);
	// Day being named: a new one (id null) or an existing one
	const [dayName, setDayName] = useState<{
		id: string | null;
		value: string;
	} | null>(null);
	// Program being named, the same way
	const [programName, setProgramName] = useState<{
		id: string | null;
		value: string;
	} | null>(null);
	const programChipsRef = useRef<ScrollViewInstance>(null);
	// A program just created: its chip is scrolled into view once laid out
	const newProgramId = useRef<string | null>(null);

	const availableExercises = movementsQuery.data ?? [];
	const isLoading =
		profileQuery.isLoading || programsQuery.isLoading || programQuery.isLoading;
	const isLoadingTypes = movementsQuery.isLoading;
	const isSaving = saveProgramMutation.isPending;
	const router = useRouter();

	// Reset the draft from the saved day when it loads, is saved, or another day is selected
	const [draftFrom, setDraftFrom] = useState<ProgramDay | null>(null);
	if (draftFrom !== day) {
		setDraftFrom(day);
		// No day while another program loads: its exercises replace the previous program's
		setExercises(
			(day?.slots ?? []).map((slot, index, slots) => {
				const partners = slot.superset_group
					? slots.filter(
							(s) =>
								s.id !== slot.id && s.superset_group === slot.superset_group,
						)
					: [];
				const parts = [
					slotDoseLine(slot, slot.movement.measure, {
						unilateral: slot.movement.unilateral,
					}),
					partners.length > 0
						? `superset avec ${partners.map((p) => p.movement.name).join(", ")}`
						: null,
				].filter(Boolean);
				return {
					slotId: slot.id,
					summary: parts.length > 0 ? parts.join(" · ") : undefined,
					cues: slot.cues,
					note: slot.note,
					movement: slot.movement,
					alternatives: slot.alternatives.map(
						(alternative) => alternative.movement,
					),
					order: index + 1,
				};
			}),
		);
	}

	// The day's exercises differ from what is saved. The slot screen saves on its own and reloads the
	// day: unsaved changes here would be lost.
	const isDirty =
		!!day &&
		(exercises.length !== day.slots.length ||
			exercises.some(
				(e, i) =>
					e.slotId !== day.slots[i]?.id ||
					e.alternatives.map((a) => a.id).join() !==
						day.slots[i]?.alternatives.map((a) => a.movement.id).join(),
			));
	// Back, the back swipe and Android's back ask before the draft is lost
	useUnsavedChangesGuard(isDirty);

	const showError = (fallback: string) => (error: unknown) =>
		Alert.alert("Erreur", errorMessage(error, fallback));

	// Names a new day or renames one, from the inline field under the day chips
	const submitDayName = () => {
		if (!dayName) return;
		const name = dayName.value.trim();
		if (!name) {
			setDayName(null);
			return;
		}
		// Two days of a program with one name could not be told apart when a session starts
		if (days.some((d) => d.id !== dayName.id && sameName(d.name, name))) {
			Alert.alert("Nom déjà pris", `Ce programme a déjà un jour « ${name} ».`);
			return;
		}
		if (dayName.id) {
			renameDay.mutate(
				{ id: dayName.id, name },
				{ onError: showError("Impossible de renommer le jour.") },
			);
		} else {
			if (!programId) return;
			createDay.mutate(
				{
					programId,
					name,
					// After the last day, even with gaps left by deleted days
					position: Math.max(0, ...days.map((d) => d.position)) + 1,
				},
				{
					onSuccess: (created) => setSelectedDayId(created.id),
					onError: showError("Impossible d’ajouter le jour."),
				},
			);
		}
		setDayName(null);
	};

	// Shows another program: its first day, a fresh draft
	const selectProgram = (id: string) => {
		setSelectedProgramId(id);
		setSelectedDayId(null);
		setDayName(null);
		setProgramName(null);
	};

	// Names a new program or renames one, from the inline field under the program chips
	const submitProgramName = () => {
		if (!programName) return;
		const name = programName.value.trim();
		if (!name) {
			setProgramName(null);
			return;
		}
		if (
			programs.some((p) => p.id !== programName.id && sameName(p.name, name))
		) {
			Alert.alert("Nom déjà pris", `Tu as déjà un programme « ${name} ».`);
			return;
		}
		if (programName.id) {
			renameProgram.mutate(
				{ id: programName.id, name },
				{ onError: showError("Impossible de renommer le programme.") },
			);
		} else {
			// The new program is shown to be filled in; the active one stays
			createProgram.mutate(
				{ name, dayName: "Jour 1" },
				{
					onSuccess: (createdId) => {
						newProgramId.current = createdId;
						selectProgram(createdId);
					},
					onError: showError("Impossible de créer le programme."),
				},
			);
		}
		setProgramName(null);
	};

	const activateProgram = (target: ProgramListItem) => {
		const profileId = profileQuery.data?.id;
		if (!profileId) return;
		setActiveProgram.mutate(
			{ profileId, programId: target.id },
			{
				// Still shown after the list is reordered around the new active program, whose chip is first
				onSuccess: () => {
					setSelectedProgramId(target.id);
					programChipsRef.current?.scrollTo({ x: 0, animated: true });
				},
				onError: showError("Impossible de changer de programme actif."),
			},
		);
	};

	const confirmDeleteProgram = (target: ProgramListItem) => {
		const profileId = profileQuery.data?.id;
		if (!profileId) return;
		// Deleting the active program makes the next one not archived active
		const nextActiveId =
			target.id === activeProgramId
				? (currentPrograms(programs).find((p) => p.id !== target.id)?.id ??
					null)
				: null;
		Alert.alert(
			`Supprimer « ${target.name} » ?`,
			"Ses jours, leurs exercices et leurs réglages sont supprimés. Les séances déjà faites restent dans l’historique.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteProgram.mutate(
							{ id: target.id, profileId, nextActiveId },
							{
								onSuccess: () => {
									setSelectedProgramId(null);
									setSelectedDayId(null);
								},
								onError: showError("Impossible de supprimer le programme."),
							},
						),
				},
			],
		);
	};

	// Archived: no longer offered nor expected, history kept. When it was the active program, the
	// database makes the oldest program not archived active.
	const confirmArchiveProgram = (target: ProgramListItem) => {
		Alert.alert(
			`Archiver « ${target.name} » ?`,
			"Ses jours ne seront plus proposés ni attendus. L’historique est conservé.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Archiver",
					onPress: () => {
						// It stays shown, marked archived, even when it was shown as the active program
						setSelectedProgramId(target.id);
						archiveProgram.mutate(target.id, {
							onError: showError("Impossible d’archiver le programme."),
						});
					},
				},
			],
		);
	};

	const restoreProgram = (target: ProgramListItem) =>
		unarchiveProgram.mutate(target.id, {
			onError: showError("Impossible de désarchiver le programme."),
		});

	// Tapping the program shown opens its menu
	const programMenuActions = (target: ProgramListItem): MenuAction[] => [
		{ id: "rename", title: "Renommer", image: "pencil" },
		...(target.id !== activeProgramId && !target.archived_at
			? [
					{
						id: "activate",
						title: "Définir comme programme actif",
						image: "checkmark.circle" as const,
					},
				]
			: []),
		// Archiving needs another program not archived to stay
		...(!target.archived_at &&
		currentPrograms(programs).some((p) => p.id !== target.id)
			? [
					{
						id: "archive",
						title: "Archiver",
						image: "archivebox" as const,
					},
				]
			: []),
		...(target.archived_at
			? [
					{
						id: "unarchive",
						title: "Désarchiver",
						image: "tray.and.arrow.up" as const,
					},
				]
			: []),
		...(programs.length > 1
			? [
					{
						id: "delete",
						title: "Supprimer",
						image: "trash" as const,
						attributes: { destructive: true },
					},
				]
			: []),
	];

	const onProgramMenuAction = (target: ProgramListItem, action: string) => {
		if (blockedByDraft()) return;
		if (action === "rename") {
			setDayName(null);
			setProgramName({ id: target.id, value: target.name });
		} else if (action === "activate") {
			activateProgram(target);
		} else if (action === "archive") {
			confirmArchiveProgram(target);
		} else if (action === "unarchive") {
			restoreProgram(target);
		} else if (action === "delete") {
			confirmDeleteProgram(target);
		}
	};

	const moveDay = (dayId: string, offset: -1 | 1) => {
		const ids = days.map((d) => d.id);
		const from = ids.indexOf(dayId);
		const to = from + offset;
		if (from < 0 || to < 0 || to >= ids.length) return;
		[ids[from], ids[to]] = [ids[to], ids[from]];
		// The moved day stays selected (the default selection is the first day)
		setSelectedDayId(dayId);
		reorderDays.mutate(ids, {
			onError: showError("Impossible de déplacer le jour."),
		});
	};

	const confirmDeleteDay = (target: ProgramDay) => {
		Alert.alert(
			`Supprimer « ${target.name} » ?`,
			"Ses exercices et leurs réglages sont supprimés. Les séances déjà faites restent dans l’historique.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteDay.mutate(target.id, {
							onSuccess: () => setSelectedDayId(null),
							onError: showError("Impossible de supprimer le jour."),
						}),
				},
			],
		);
	};

	// A change to the days reloads the program, and with it this draft
	const blockedByDraft = () => {
		if (!isDirty) return false;
		Alert.alert(
			"Modifications non enregistrées",
			"Enregistre d’abord les exercices du jour.",
		);
		return true;
	};

	// Showing another day or program starts a new draft: the unsaved one is abandoned only once confirmed
	const confirmDiscard = (then: () => void) => {
		if (!isDirty) {
			then();
			return;
		}
		Alert.alert(
			"Abandonner les modifications ?",
			"Les exercices du jour ne sont pas enregistrés.",
			[
				{ text: "Continuer", style: "cancel" },
				{ text: "Abandonner", style: "destructive", onPress: then },
			],
		);
	};

	// Tapping the selected day opens its menu
	const dayMenuActions = (target: ProgramDay): MenuAction[] => {
		const index = days.findIndex((d) => d.id === target.id);
		return [
			{ id: "rename", title: "Renommer", image: "pencil" },
			...(index > 0
				? [
						{
							id: "move-before",
							title: "Déplacer avant",
							image: "arrow.left" as const,
						},
					]
				: []),
			...(index < days.length - 1
				? [
						{
							id: "move-after",
							title: "Déplacer après",
							image: "arrow.right" as const,
						},
					]
				: []),
			...(days.length > 1
				? [
						{
							id: "delete",
							title: "Supprimer",
							image: "trash" as const,
							attributes: { destructive: true },
						},
					]
				: []),
		];
	};

	const onDayMenuAction = (target: ProgramDay, action: string) => {
		if (blockedByDraft()) return;
		if (action === "rename") {
			setProgramName(null);
			setDayName({ id: target.id, value: target.name });
		} else if (action === "move-before") {
			moveDay(target.id, -1);
		} else if (action === "move-after") {
			moveDay(target.id, 1);
		} else if (action === "delete") {
			confirmDeleteDay(target);
		}
	};

	const openSlotSettings = (slotId: string) => {
		if (isDirty) {
			Alert.alert(
				"Modifications non enregistrées",
				"Enregistre d’abord le jour, puis règle l’exercice.",
			);
			return;
		}
		router.push(`/slot-edit/${slotId}?programId=${programId}`);
	};

	const openAddExercise = () => {
		setTargetExercise(null);
		setIsPickerOpen(true);
	};

	const openAddAlternative = (index: number) => {
		setTargetExercise(index);
		setIsPickerOpen(true);
	};

	const handleSelect = (exercise: MovementRef) => {
		if (targetExercise === null) {
			const newOrder = exercises.length + 1;
			setExercises([
				...exercises,
				{ movement: exercise, order: newOrder, alternatives: [] },
			]);
		} else {
			// An alternative is another movement than the slot's, listed once
			const target = exercises[targetExercise];
			if (
				target.movement.id === exercise.id ||
				target.alternatives.some((a) => a.id === exercise.id)
			) {
				setIsPickerOpen(false);
				return;
			}
			setExercises(
				exercises.map((e, i) =>
					i === targetExercise
						? { ...e, alternatives: [...e.alternatives, exercise] }
						: e,
				),
			);
		}
		setIsPickerOpen(false);
	};

	const moveExerciseUp = (index: number) => {
		if (index === 0) return;
		const updated = [...exercises];
		const temp = updated[index - 1];
		updated[index - 1] = updated[index];
		updated[index] = temp;
		setExercises(updated.map((e, i) => ({ ...e, order: i + 1 })));
	};

	const moveExerciseDown = (index: number) => {
		if (index === exercises.length - 1) return;
		const updated = [...exercises];
		const temp = updated[index + 1];
		updated[index + 1] = updated[index];
		updated[index] = temp;
		setExercises(updated.map((e, i) => ({ ...e, order: i + 1 })));
	};

	const removeExercise = (index: number) => {
		const updated = exercises
			.filter((_, i) => i !== index)
			.map((e, i) => ({ ...e, order: i + 1 }));
		setExercises(updated);
	};

	const moveAlternativeUp = (exerciseIndex: number, altIndex: number) => {
		if (altIndex === 0) return;
		const updated = [...exercises];
		const alts = updated[exerciseIndex].alternatives;
		const temp = alts[altIndex - 1];
		alts[altIndex - 1] = alts[altIndex];
		alts[altIndex] = temp;
		setExercises(updated);
	};

	const moveAlternativeDown = (exerciseIndex: number, altIndex: number) => {
		const updated = [...exercises];
		const alts = updated[exerciseIndex].alternatives;
		if (altIndex === alts.length - 1) return;
		const temp = alts[altIndex + 1];
		alts[altIndex + 1] = alts[altIndex];
		alts[altIndex] = temp;
		setExercises(updated);
	};

	const removeAlternative = (exerciseIndex: number, altIndex: number) => {
		const updated = [...exercises];
		updated[exerciseIndex].alternatives = updated[
			exerciseIndex
		].alternatives.filter((_, i) => i !== altIndex);
		setExercises(updated);
	};

	const saveProgram = () => {
		if (isSaving || !day) return;
		saveProgramMutation.mutate(
			{
				dayId: day.id,
				slots: exercises.map((ex) => ({
					id: ex.slotId,
					movementId: ex.movement.id,
					alternativeIds: ex.alternatives.map((alt) => alt.id),
				})),
			},
			{
				// The screen stays: the draft starts again from the saved day once it reloads
				onSuccess: () =>
					toast.show({ variant: "success", label: "Jour enregistré" }),
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer le jour."),
					),
			},
		);
	};

	return (
		<View className="flex-1 bg-background">
			<FormHeader canSave={isDirty} isSaving={isSaving} onSave={saveProgram} />
			<Screen keyboard>
				{/* Program days */}
				<View className="mb-4">
					{/* Programs: the one shown is edited; the active one is suggested first for a session */}
					<Text className="text-sm text-muted mb-3">Programmes</Text>
					<ScrollView
						ref={programChipsRef}
						horizontal
						showsHorizontalScrollIndicator={false}
						className="mb-4"
					>
						<View className="flex-row gap-2">
							{programs.map((p) => {
								const shown = p.id === programId;
								const chip = (
									<>
										<Text
											className={
												shown
													? "text-background font-medium"
													: "text-foreground"
											}
										>
											{p.name}
										</Text>
										{programs.length > 1 && p.id === activeProgramId && (
											<Text
												className={
													shown
														? "text-xs text-background"
														: "text-xs text-muted"
												}
											>
												· actif
											</Text>
										)}
										{p.archived_at && (
											<Text
												className={
													shown
														? "text-xs text-background"
														: "text-xs text-muted"
												}
											>
												· archivé
											</Text>
										)}
										{shown && (
											<ChevronDown size={14} color={themeColors.background} />
										)}
									</>
								);
								// The program shown opens its menu (native, anchored on the chip)
								if (shown) {
									return (
										<View
											key={p.id}
											// A new program's chip, and an archived one's (listed last), is brought into
											// view once laid out, when it is created, picked or archived
											onLayout={(event) => {
												const isNew = newProgramId.current === p.id;
												if (!isNew && !p.archived_at) return;
												if (isNew) newProgramId.current = null;
												programChipsRef.current?.scrollTo({
													x: Math.max(0, event.nativeEvent.layout.x - 16),
													animated: true,
												});
											}}
										>
											<MenuView
												title={p.name}
												actions={programMenuActions(p)}
												onPressAction={(event) =>
													onProgramMenuAction(p, event.nativeEvent.event)
												}
											>
												<View
													accessible
													accessibilityRole="button"
													accessibilityState={{ selected: true }}
													accessibilityHint="Renommer, rendre actif, archiver ou supprimer ce programme"
													className="flex-row items-center gap-1 px-4 py-2 rounded-lg border bg-foreground border-foreground"
												>
													{chip}
												</View>
											</MenuView>
										</View>
									);
								}
								return (
									<TouchableOpacity
										key={p.id}
										onPress={() => confirmDiscard(() => selectProgram(p.id))}
										accessibilityState={{ selected: false }}
										className="flex-row items-center gap-1 px-4 py-2 rounded-lg border border-border bg-default/30"
									>
										{chip}
									</TouchableOpacity>
								);
							})}
							<TouchableOpacity
								onPress={() => {
									if (blockedByDraft()) return;
									setDayName(null);
									setProgramName({ id: null, value: "" });
								}}
								className="px-4 py-2 rounded-lg border border-dashed border-border"
							>
								<Text className="text-muted">+ Programme</Text>
							</TouchableOpacity>
						</View>
					</ScrollView>
					{programName && (
						<View className="mb-4 flex-row items-center gap-2">
							<Input
								className="flex-1"
								value={programName.value}
								onChangeText={(value) =>
									setProgramName({ ...programName, value })
								}
								placeholder="Nom du programme"
								autoFocus
								selectTextOnFocus
								clearButtonMode="while-editing"
								returnKeyType="done"
								onSubmitEditing={submitProgramName}
							/>
							<Button size="sm" onPress={submitProgramName}>
								<Button.Label>
									{programName.id ? "Renommer" : "Créer"}
								</Button.Label>
							</Button>
							<TouchableOpacity
								onPress={() => setProgramName(null)}
								accessibilityRole="button"
								accessibilityLabel="Annuler"
								hitSlop={8}
							>
								<XIcon size={18} color={themeColors.mutedForeground} />
							</TouchableOpacity>
						</View>
					)}
					<Text className="text-sm text-muted mb-3">
						Jours d&apos;entraînement
					</Text>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						className="mb-4"
					>
						<View className="flex-row gap-2">
							{days.map((d) =>
								// The selected day opens its menu (native, anchored on the chip)
								day?.id === d.id ? (
									<MenuView
										key={d.id}
										title={d.name}
										actions={dayMenuActions(d)}
										onPressAction={(event) =>
											onDayMenuAction(d, event.nativeEvent.event)
										}
									>
										<View
											accessible
											accessibilityRole="button"
											accessibilityState={{ selected: true }}
											accessibilityHint="Renommer, déplacer ou supprimer ce jour"
											className="flex-row items-center gap-1 px-4 py-2 rounded-lg border bg-foreground border-foreground"
										>
											<Text className="text-background font-medium">
												{d.name}
											</Text>
											<ChevronDown size={14} color={themeColors.background} />
										</View>
									</MenuView>
								) : (
									<TouchableOpacity
										key={d.id}
										onPress={() => confirmDiscard(() => setSelectedDayId(d.id))}
										className="flex-row items-center gap-1 px-4 py-2 rounded-lg border border-border bg-default/30"
									>
										<Text className="text-foreground">{d.name}</Text>
									</TouchableOpacity>
								),
							)}
							<TouchableOpacity
								onPress={() => {
									if (blockedByDraft()) return;
									setProgramName(null);
									setDayName({ id: null, value: `Jour ${days.length + 1}` });
								}}
								className="px-4 py-2 rounded-lg border border-dashed border-border"
							>
								<Text className="text-muted">+ Jour</Text>
							</TouchableOpacity>
						</View>
					</ScrollView>
					{dayName && (
						<View className="mb-4 flex-row items-center gap-2">
							<Input
								className="flex-1"
								value={dayName.value}
								onChangeText={(value) => setDayName({ ...dayName, value })}
								placeholder="Nom du jour"
								autoFocus
								selectTextOnFocus
								clearButtonMode="while-editing"
								returnKeyType="done"
								onSubmitEditing={submitDayName}
							/>
							<Button size="sm" onPress={submitDayName}>
								<Button.Label>
									{dayName.id ? "Renommer" : "Ajouter"}
								</Button.Label>
							</Button>
							<TouchableOpacity
								onPress={() => setDayName(null)}
								accessibilityRole="button"
								accessibilityLabel="Annuler"
								hitSlop={8}
							>
								<XIcon size={18} color={themeColors.mutedForeground} />
							</TouchableOpacity>
						</View>
					)}
				</View>

				{/* How often the day is meant to be done: a reload of the day would reset unsaved exercises */}
				{day && (
					<DayCadenceCard
						key={`${day.id}:${day.cadence}:${day.cadence_count}:${day.min_gap_hours}`}
						day={day}
						canChange={() => !blockedByDraft()}
					/>
				)}
				{day && (
					<DayModeCard
						key={`${day.id}:${day.execution_mode}`}
						day={day}
						canChange={() => !blockedByDraft()}
					/>
				)}

				{/* Add Exercise Button */}
				<Button onPress={openAddExercise} className="mb-4">
					<PlusCircle size={18} color={themeColors.accentForeground} />
					<Button.Label>Ajouter un exercice</Button.Label>
				</Button>

				{/* Exercises List */}
				{isLoading ? (
					<View className="flex-1 items-center justify-center py-8">
						<ActivityIndicator size="large" />
						<Text className="text-muted mt-2">Chargement du programme…</Text>
					</View>
				) : exercises.length === 0 ? (
					<View className="bg-default/30 rounded-lg p-6 items-center">
						<Text className="text-muted text-center">
							Aucun exercice ce jour-là. Ajoute le premier !
						</Text>
					</View>
				) : (
					<View>
						{exercises.map((exercise, index) => (
							<View
								key={index}
								className="mb-3 rounded-xl border border-border bg-surface p-4"
							>
								<View
									className={
										fontScale > 1.2
											? "gap-2"
											: "flex-row items-center justify-between"
									}
								>
									<View className="flex-1">
										<Text className="text-lg font-semibold text-foreground">
											{exercise.order}. {exercise.movement.name}
										</Text>
										<Text className="text-sm text-muted">
											{exercise.summary ?? "3 × 8–12 (par défaut)"}
										</Text>
										{exercise.note ? (
											<Text className="text-sm text-muted" numberOfLines={2}>
												{exercise.note}
											</Text>
										) : null}
										{hasCues(exercise.cues, exercise.note ?? null) && (
											<TouchableOpacity
												onPress={() => setCuesOf(exercise)}
												accessibilityRole="button"
												accessibilityLabel={`Consignes de ${exercise.movement.name}`}
												className="mt-1 flex-row items-center gap-1 self-start"
												hitSlop={6}
											>
												<InfoIcon size={14} color={themeColors.brand} />
												<Text className="text-sm text-accent">Consignes</Text>
											</TouchableOpacity>
										)}
									</View>
									<View className="flex-row items-center gap-1">
										{exercise.slotId && (
											<TouchableOpacity
												onPress={() => openSlotSettings(exercise.slotId!)}
												accessibilityRole="button"
												accessibilityLabel={`Régler ${exercise.movement.name}`}
												className="p-2 rounded-lg bg-default/50"
											>
												<SlidersHorizontal
													size={16}
													color={themeColors.foreground}
												/>
											</TouchableOpacity>
										)}
										<TouchableOpacity
											onPress={() => openAddAlternative(index)}
											accessibilityRole="button"
											accessibilityLabel={`Ajouter une alternative à ${exercise.movement.name}`}
											className="p-2 rounded-lg bg-foreground/10"
										>
											<PlusCircle size={16} color={themeColors.brand} />
										</TouchableOpacity>
										<TouchableOpacity
											disabled={index === 0}
											onPress={() => moveExerciseUp(index)}
											accessibilityRole="button"
											accessibilityLabel={`Monter ${exercise.movement.name}`}
											className={`p-2 rounded-lg ${
												index === 0 ? "bg-default/30" : "bg-default/50"
											}`}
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
											disabled={index === exercises.length - 1}
											onPress={() => moveExerciseDown(index)}
											accessibilityRole="button"
											accessibilityLabel={`Descendre ${exercise.movement.name}`}
											className={`p-2 rounded-lg ${
												index === exercises.length - 1
													? "bg-default/30"
													: "bg-default/50"
											}`}
										>
											<ChevronDown
												size={16}
												color={
													index === exercises.length - 1
														? themeColors.mutedForeground
														: themeColors.foreground
												}
											/>
										</TouchableOpacity>
										<TouchableOpacity
											onPress={() => removeExercise(index)}
											accessibilityRole="button"
											accessibilityLabel={`Retirer ${exercise.movement.name}`}
											className="p-2 rounded-lg bg-danger-soft"
										>
											<Minus size={16} color={themeColors.destructive} />
										</TouchableOpacity>
									</View>
								</View>

								{exercise.alternatives.length > 0 && (
									<View className="mt-3 ml-4">
										{exercise.alternatives.map((alt, altIndex) => (
											<View
												key={alt.id}
												className="flex-row items-center justify-between border-l-2 border-border py-2 px-3 bg-default/20 rounded-r-lg"
											>
												<Text className="text-foreground flex-1">
													{exercise.order}.{altIndex + 1}. {alt.name}
												</Text>
												<View className="flex-row items-center gap-1">
													<TouchableOpacity
														disabled={altIndex === 0}
														onPress={() => moveAlternativeUp(index, altIndex)}
														accessibilityRole="button"
														accessibilityLabel={`Monter ${alt.name}`}
														className={`p-1 rounded ${
															altIndex === 0 ? "bg-default/30" : "bg-default/50"
														}`}
													>
														<ChevronUp
															size={14}
															color={
																altIndex === 0
																	? themeColors.mutedForeground
																	: themeColors.foreground
															}
														/>
													</TouchableOpacity>
													<TouchableOpacity
														disabled={
															altIndex === exercise.alternatives.length - 1
														}
														onPress={() => moveAlternativeDown(index, altIndex)}
														accessibilityRole="button"
														accessibilityLabel={`Descendre ${alt.name}`}
														className={`p-1 rounded ${
															altIndex === exercise.alternatives.length - 1
																? "bg-default/30"
																: "bg-default/50"
														}`}
													>
														<ChevronDown
															size={14}
															color={
																altIndex === exercise.alternatives.length - 1
																	? themeColors.mutedForeground
																	: themeColors.foreground
															}
														/>
													</TouchableOpacity>
													<TouchableOpacity
														onPress={() => removeAlternative(index, altIndex)}
														accessibilityRole="button"
														accessibilityLabel={`Retirer l’alternative ${alt.name}`}
														className="p-1 rounded bg-danger-soft"
													>
														<Minus size={14} color={themeColors.destructive} />
													</TouchableOpacity>
												</View>
											</View>
										))}
									</View>
								)}
							</View>
						))}
					</View>
				)}
			</Screen>

			<CuesSheet
				title={cuesOf?.movement.name ?? ""}
				slot={
					cuesOf
						? {
								cues: cuesOf.cues,
								note: cuesOf.note ?? null,
								dose: cuesOf.summary,
							}
						: null
				}
				onClose={() => setCuesOf(null)}
			/>

			{/* Exercise Picker BottomSheet */}
			<Sheet
				isOpen={isPickerOpen}
				onClose={() => setIsPickerOpen(false)}
				snapPoints={PICKER_SNAP_POINTS}
				title={
					targetExercise === null
						? "Choisir un exercice"
						: "Choisir une alternative"
				}
			>
				{isLoadingTypes ? (
					<View className="items-center py-8">
						<ActivityIndicator size="large" />
						<Text className="text-muted mt-2">Chargement…</Text>
					</View>
				) : availableExercises.length === 0 ? (
					<View className="bg-default/30 rounded-lg p-6 items-center">
						<Text className="text-muted text-center">
							Aucun exercice. Crée-en un dans « Mes exercices ».
						</Text>
					</View>
				) : (
					<MovementPicker
						movements={availableExercises}
						selectedId={null}
						onPick={handleSelect}
					/>
				)}
				<Button
					onPress={() => setIsPickerOpen(false)}
					variant="outline"
					className="mt-4"
				>
					<XIcon size={16} color={themeColors.mutedForeground} />
					<Button.Label>Fermer</Button.Label>
				</Button>
			</Sheet>
		</View>
	);
}
