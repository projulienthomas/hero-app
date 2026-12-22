import type { MenuAction } from "@expo/ui/community/menu";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PlusCircle } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { errorMessage } from "@/lib/errors";
import { CuesSheet } from "@/components/cues-sheet";
import { DayCadenceCard } from "@/components/day-cadence-card";
import { DayModeCard } from "@/components/day-mode-card";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { Fold } from "@/components/fold-row";
import { FormHeader } from "@/components/form-header";
import { MovementPicker } from "@/components/movement-picker";
import { Screen, ScreenLoading } from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { useToast } from "heroui-native";
import {
	NameField,
	PickerRow,
	ProgramExerciseRow,
	type ExerciseAction,
	type ExerciseProgram,
	type MovementRef,
} from "@/components/program-parts";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { cadenceText } from "@/lib/pathway/cadence";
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
import { slotDoseLine } from "@/lib/program/dose-text";
import { type ProgramDay, type ProgramListItem } from "@/lib/queries/types";

// Prefix of a menu's action that shows another program or session
const SHOW = "show:";

// Fixed height: the picker can list more movements than fit on screen
const PICKER_SNAP_POINTS = ["90%"];

// The programs and their days, edited in place (a push, not a modal): the exercises of the day shown are
// a draft saved with « Enregistrer » in the header; leaving or showing another day asks first.
// Names compared as the user reads them: case and surrounding spaces aside
const sameName = (a: string, b: string) =>
	a.trim().toLocaleLowerCase("fr") === b.trim().toLocaleLowerCase("fr");

export default function ProgramPage() {
	// Opened on a program and one of its sessions, or on the active program
	const params = useLocalSearchParams<{ programId?: string; dayId?: string }>();
	const { toast } = useToast();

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
		params.programId ?? null,
	);
	const programId =
		programs.find((p) => p.id === selectedProgramId)?.id ??
		activeProgramId ??
		programs[0]?.id ??
		null;
	const program = programs.find((p) => p.id === programId) ?? null;
	const programQuery = useProgram(programId);
	const days = programQuery.data?.program_days ?? [];
	const [selectedDayId, setSelectedDayId] = useState<string | null>(
		params.dayId ?? null,
	);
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

	// Names a new day or renames one, from the inline field under the pickers
	const submitDayName = () => {
		if (!dayName) return;
		const name = dayName.value.trim();
		if (!name) {
			setDayName(null);
			return;
		}
		// Two days of a program with one name could not be told apart when a session starts
		if (days.some((d) => d.id !== dayName.id && sameName(d.name, name))) {
			Alert.alert(
				"Nom déjà pris",
				`Ce programme a déjà une séance « ${name} ».`,
			);
			return;
		}
		if (dayName.id) {
			renameDay.mutate(
				{ id: dayName.id, name },
				{ onError: showError("Impossible de renommer la séance.") },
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
					onError: showError("Impossible d’ajouter la séance."),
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

	// Names a new program or renames one, from the inline field under the pickers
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
				{ name, dayName: "Séance 1" },
				{
					onSuccess: selectProgram,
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
				// Still shown after the list is reordered around the new active program
				onSuccess: () => setSelectedProgramId(target.id),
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
			"Ses séances, leurs exercices et leurs réglages sont supprimés. Ce que tu as déjà fait reste dans l’historique.",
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
			"Ses séances ne seront plus proposées ni attendues. L’historique est conservé.",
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

	// What can be done to the program shown, under the programs to pick from
	const programActions = (target: ProgramListItem): MenuAction[] => [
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

	const programMenuActions = (): MenuAction[] => [
		...programs.map((p) => ({
			id: `${SHOW}${p.id}`,
			title: p.archived_at
				? `${p.name} (archivé)`
				: programs.length > 1 && p.id === activeProgramId
					? `${p.name} (actif)`
					: p.name,
			state: p.id === programId ? ("on" as const) : ("off" as const),
		})),
		{ id: "new", title: "Nouveau programme", image: "plus" },
		...(program
			? [
					{
						id: "manage",
						title: "Modifier ce programme",
						image: "ellipsis.circle" as const,
						subactions: programActions(program),
					},
				]
			: []),
	];

	const onProgramMenuAction = (action: string) => {
		if (action.startsWith(SHOW)) {
			const id = action.slice(SHOW.length);
			if (id !== programId) confirmDiscard(() => selectProgram(id));
			return;
		}
		if (blockedByDraft()) return;
		if (action === "new") {
			setDayName(null);
			setProgramName({ id: null, value: "" });
			return;
		}
		const target = program;
		if (!target) return;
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
			onError: showError("Impossible de déplacer la séance."),
		});
	};

	const confirmDeleteDay = (target: ProgramDay) => {
		Alert.alert(
			`Supprimer « ${target.name} » ?`,
			"Ses exercices et leurs réglages sont supprimés. Ce que tu as déjà fait reste dans l’historique.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteDay.mutate(target.id, {
							onSuccess: () => setSelectedDayId(null),
							onError: showError("Impossible de supprimer la séance."),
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
			"Enregistre d’abord les exercices de la séance.",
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
			"Les exercices de la séance ne sont pas enregistrés.",
			[
				{ text: "Continuer", style: "cancel" },
				{ text: "Abandonner", style: "destructive", onPress: then },
			],
		);
	};

	// What can be done to the session shown, under the sessions to pick from
	const dayActions = (target: ProgramDay): MenuAction[] => {
		const index = days.findIndex((d) => d.id === target.id);
		return [
			{ id: "rename", title: "Renommer", image: "pencil" },
			...(index > 0
				? [
						{
							id: "move-before",
							title: "Placer avant",
							image: "arrow.up" as const,
						},
					]
				: []),
			...(index < days.length - 1
				? [
						{
							id: "move-after",
							title: "Placer après",
							image: "arrow.down" as const,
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

	const dayMenuActions = (): MenuAction[] => [
		...days.map((d) => ({
			id: `${SHOW}${d.id}`,
			title: d.name,
			state: d.id === day?.id ? ("on" as const) : ("off" as const),
		})),
		{ id: "new", title: "Nouvelle séance", image: "plus" },
		...(day
			? [
					{
						id: "manage",
						title: "Modifier cette séance",
						image: "ellipsis.circle" as const,
						subactions: dayActions(day),
					},
				]
			: []),
	];

	const onDayMenuAction = (action: string) => {
		if (action.startsWith(SHOW)) {
			const id = action.slice(SHOW.length);
			if (id !== day?.id) confirmDiscard(() => setSelectedDayId(id));
			return;
		}
		if (blockedByDraft()) return;
		if (action === "new") {
			setProgramName(null);
			setDayName({ id: null, value: `Séance ${days.length + 1}` });
			return;
		}
		const target = day;
		if (!target) return;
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
				"Enregistre d’abord la séance, puis règle l’exercice.",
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

	const moveAlternative = (index: number, from: number, offset: -1 | 1) => {
		const alternatives = [...exercises[index].alternatives];
		const to = from + offset;
		if (to < 0 || to >= alternatives.length) return;
		[alternatives[from], alternatives[to]] = [
			alternatives[to],
			alternatives[from],
		];
		setExercises(
			exercises.map((e, i) => (i === index ? { ...e, alternatives } : e)),
		);
	};

	const removeAlternative = (index: number, altIndex: number) =>
		setExercises(
			exercises.map((e, i) =>
				i === index
					? {
							...e,
							alternatives: e.alternatives.filter((_, j) => j !== altIndex),
						}
					: e,
			),
		);

	const onExerciseAction = (index: number, action: ExerciseAction) => {
		if (action.kind === "alternative") openAddAlternative(index);
		else if (action.kind === "cues") setCuesOf(exercises[index]);
		else if (action.kind === "up") moveExerciseUp(index);
		else if (action.kind === "down") moveExerciseDown(index);
		else if (action.kind === "remove") removeExercise(index);
		else if (action.kind === "alternative-up")
			moveAlternative(index, action.index, -1);
		else if (action.kind === "alternative-down")
			moveAlternative(index, action.index, 1);
		else if (action.kind === "alternative-remove")
			removeAlternative(index, action.index);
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
					toast.show({ variant: "success", label: "Séance enregistrée" }),
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer la séance."),
					),
			},
		);
	};

	return (
		<View className="flex-1 bg-background">
			<FormHeader canSave={isDirty} isSaving={isSaving} onSave={saveProgram} />
			<Screen keyboard contentContainerClassName="gap-5">
				{/* Which program, which session: each a menu, with what can be done to it */}
				<View className="rounded-card bg-surface px-4">
					<PickerRow
						label="Programme"
						value={program?.name ?? ""}
						actions={programMenuActions()}
						onAction={onProgramMenuAction}
						isFirst
					/>
					<PickerRow
						label="Séance"
						value={day?.name ?? ""}
						actions={dayMenuActions()}
						onAction={onDayMenuAction}
					/>
				</View>
				{programName && (
					<NameField
						value={programName.value}
						placeholder="Nom du programme"
						submitLabel={programName.id ? "Renommer" : "Créer"}
						onChange={(value) => setProgramName({ ...programName, value })}
						onSubmit={submitProgramName}
						onCancel={() => setProgramName(null)}
					/>
				)}
				{dayName && (
					<NameField
						value={dayName.value}
						placeholder="Nom de la séance"
						submitLabel={dayName.id ? "Renommer" : "Ajouter"}
						onChange={(value) => setDayName({ ...dayName, value })}
						onSubmit={submitDayName}
						onCancel={() => setDayName(null)}
					/>
				)}

				{/* The session's exercises: a tap opens the settings of one */}
				{isLoading ? (
					<ScreenLoading className="py-8" />
				) : (
					day && (
						<View className="gap-3">
							{exercises.length > 0 ? (
								<View className="rounded-card bg-surface pl-4 pr-1">
									{exercises.map((exercise, index) => (
										<ProgramExerciseRow
											key={exercise.slotId ?? `new-${index}`}
											exercise={exercise}
											index={index}
											count={exercises.length}
											onOpen={openSlotSettings}
											onAction={(action) => onExerciseAction(index, action)}
										/>
									))}
								</View>
							) : (
								<Text className="py-4 text-center text-muted">
									Aucun exercice dans cette séance.
								</Text>
							)}
							<Button variant="secondary" onPress={openAddExercise}>
								<Button.Icon icon={PlusCircle} />
								<Button.Label>Ajouter un exercice</Button.Label>
							</Button>
						</View>
					)
				)}

				{/* How often and how the session is done: a reload of the day would reset unsaved exercises */}
				{day && (
					<View className="rounded-card bg-surface px-4">
						<Fold
							title="Fréquence et déroulé"
							summary={[
								cadenceText(day.cadence, day.cadence_count, day.min_gap_hours),
								day.execution_mode === "quick"
									? "liste à cocher"
									: "série après série",
							].join(" · ")}
							isFirst
						>
							<View className="gap-6">
								<DayCadenceCard
									key={`cadence:${day.id}:${day.cadence}:${day.cadence_count}:${day.min_gap_hours}`}
									day={day}
									canChange={() => !blockedByDraft()}
								/>
								<DayModeCard
									key={`mode:${day.id}:${day.execution_mode}`}
									day={day}
									canChange={() => !blockedByDraft()}
								/>
							</View>
						</Fold>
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
					variant="secondary"
					className="mt-4"
				>
					<Button.Label>Fermer</Button.Label>
				</Button>
			</Sheet>
		</View>
	);
}
