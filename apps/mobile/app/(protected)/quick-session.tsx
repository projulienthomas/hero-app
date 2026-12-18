import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input } from "heroui-native";
import {
	CheckIcon,
	CircleIcon,
	InfoIcon,
	PencilIcon,
	TimerIcon,
} from "lucide-react-native";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { CuesSheet } from "@/components/cues-sheet";
import { FeelPicker, type FeelValue } from "@/components/feel-picker";
import { FormError } from "@/components/form-error";
import {
	Screen,
	SCREEN_CONTENT,
	ScreenLoading,
	ScreenMessage,
} from "@/components/screen";
import { Sheet } from "@/components/sheet";
import { TimerCompact } from "@/components/timer-compact";
import { Text } from "@/components/ui/text";
import { availableAt } from "@/lib/equipment/places";
import { resolveDay, swapsOf, variantBadge } from "@/lib/equipment/resolve";
import { prescriptionTemplate } from "@/lib/equipment/template";
import { alternativeDone, slotAsVariant } from "@/lib/equipment/variant";
import { errorMessage } from "@/lib/errors";
import {
	COUNT_MAX_LENGTH,
	countProblem,
	LOAD_MAX_LENGTH,
	loadProblem,
	parseSetNumber,
} from "@/lib/logged-sets";
import { slotWithMovementSettings } from "@/lib/movement-settings";
import { hasCues } from "@/lib/program/cues";
import { slotDoseLine } from "@/lib/program/dose-text";
import { useSaveExercise } from "@/lib/queries/exercises";
import { useMovementSettings } from "@/lib/queries/movements";
import { usePlaces } from "@/lib/queries/places";
import { useProgram } from "@/lib/queries/programs";
import { useSession } from "@/lib/queries/sessions";
import { hasNoLoad, type Slot, type Trophy } from "@/lib/queries/types";
import { celebrateSession } from "@/lib/session/celebrate";
import { feelToSave } from "@/lib/session/feel";
import { sharedTolerance } from "@/lib/session/tolerance";
import {
	chronoSeconds,
	entrySets,
	entryText,
	prefilledEntry,
	uniformEntry,
	type QuickEntry,
} from "@/lib/session/quick-routine";
import {
	useFinishSession,
	withTimeout,
} from "@/lib/session/use-finish-session";
import { createTapGuard } from "@/lib/tap-guard";
import { useThemeColors } from "@/lib/theme";
import { trophyTitle } from "@/lib/trophies";
import { cn } from "@/lib/utils";

type EditForm = {
	setCount: string;
	value: string;
	hold: string;
	distance: string;
	weight: string;
};

const quickSlot = (slot: Slot) => ({
	id: slot.id,
	movementId: slot.movement_id,
	measure: slot.movement.measure,
	unilateral: slot.movement.unilateral,
	set_prescriptions: slot.set_prescriptions,
});

// What the edit sheet shows of an entry: the first set's values stand for every set
const formOf = (entry: QuickEntry): EditForm => {
	const first = entry.sets[0];
	return {
		setCount: String(entry.sets.length),
		value: first ? String(first.value) : "",
		hold: first?.holdSeconds ? String(first.holdSeconds) : "",
		distance: first?.distanceM ? String(first.distanceM).replace(".", ",") : "",
		weight: entry.weight > 0 ? String(entry.weight).replace(".", ",") : "",
	};
};

// « 12,5 » and « 12.5 » are both read; empty is null
function readNumber(text: string): number | null {
	return text.trim() === "" ? null : parseSetNumber(text);
}

// The « Routine express » of a day run as a checklist (program_days.execution_mode = 'quick'): no body
// weight, no warm-up. Each exercise is ticked with its prescription, editable in one tap, with its
// « Chrono » (the one countdown, ADR-0007) and its « Consignes ». « Terminer la routine » saves an
// ordinary session, with an optional ressenti for its exercises.
export default function QuickSession() {
	const params = useLocalSearchParams<{ sessionId: string }>();
	const router = useRouter();
	const themeColors = useThemeColors();
	const sessionQuery = useSession(params.sessionId);
	const programQuery = useProgram(
		sessionQuery.data?.program_day?.program_id ?? null,
	);
	const settingsQuery = useMovementSettings();
	const placesQuery = usePlaces();
	const saveExercise = useSaveExercise();
	const finishing = useFinishSession();

	// What is noted per slot once changed by hand; a slot not in it records its prescription
	const [entries, setEntries] = useState<Record<string, QuickEntry>>({});
	const [checked, setChecked] = useState<string[]>([]);
	const [chronoFor, setChronoFor] = useState<string | null>(null);
	const [cuesFor, setCuesFor] = useState<string | null>(null);
	const [editFor, setEditFor] = useState<string | null>(null);
	const [form, setForm] = useState<EditForm | null>(null);
	const [formProblem, setFormProblem] = useState<string | null>(null);
	const [feel, setFeel] = useState<FeelValue>({ effort: null, feel: null });
	const [isFinishing, setIsFinishing] = useState(false);
	// The movement picked by hand for a slot, over the place's choice
	const [picks, setPicks] = useState<Record<string, string>>({});
	const [variantFor, setVariantFor] = useState<string | null>(null);
	// The slots the server confirmed: a retry after a failure sends nothing twice
	const [savedSlots, setSavedSlots] = useState<string[]>([]);
	// Logged exercise ids chosen once per slot: a retry rewrites the same rows
	const idsRef = useRef<Record<string, string>>({});
	const trophiesRef = useRef<Trophy[]>([]);
	const finishGuard = useRef(createTapGuard()).current;

	const session = sessionQuery.data ?? null;
	const settings = settingsQuery.data ?? new Map();
	const day =
		programQuery.data?.program_days.find(
			(d) => d.id === session?.program_day_id,
		) ?? null;
	const baseSlots = (day?.slots ?? []).map((slot) =>
		slotWithMovementSettings(slot, settings),
	);
	// Where the routine is done (ADR-0013): each slot's movement is the one its equipment allows, and a
	// variant brings its own dose. A movement picked by hand wins.
	const place =
		(placesQuery.data ?? []).find((item) => item.id === session?.place_id) ??
		null;
	const placeSwaps = swapsOf(resolveDay(baseSlots, place));
	const movementIdOf = (slot: Slot) =>
		picks[slot.id] ?? placeSwaps[slot.id] ?? slot.movement_id;
	const slots = baseSlots.map((slot) => {
		const movementId = movementIdOf(slot);
		const movement =
			alternativeDone(slot.alternatives, movementId)?.movement ?? slot.movement;
		return slotAsVariant(
			slot,
			movementId,
			prescriptionTemplate(slot, movement),
		);
	});
	// Slots this session already logged (from the session screen, or a routine saved halfway)
	const loggedSlots = new Set(
		(session?.logged_exercises ?? [])
			.map((exercise) => exercise.slot_id)
			.filter((id): id is string => id !== null && !savedSlots.includes(id)),
	);

	// A variant's own load fills the load of a movement done with one
	const entryOf = (slot: Slot) => {
		if (entries[slot.id]) return entries[slot.id];
		const prefilled = prefilledEntry(quickSlot(slot));
		const load = alternativeDone(slot.alternatives, slot.movement_id)?.load_kg;
		return load != null && !hasNoLoad(slot.movement)
			? { ...prefilled, weight: load }
			: prefilled;
	};
	// Another movement for the slot: what was noted for the one before is dropped
	const pickMovement = (slotId: string, movementId: string) => {
		setPicks((current) => ({ ...current, [slotId]: movementId }));
		setEntries((current) => {
			const { [slotId]: _, ...rest } = current;
			return rest;
		});
		setVariantFor(null);
	};
	const toggle = (slotId: string) =>
		setChecked((current) =>
			current.includes(slotId)
				? current.filter((id) => id !== slotId)
				: [...current, slotId],
		);

	const openEdit = (slot: Slot) => {
		setForm(formOf(entryOf(slot)));
		setFormProblem(null);
		setEditFor(slot.id);
	};

	const editSlot = slots.find((slot) => slot.id === editFor) ?? null;

	const saveEdit = () => {
		if (!editSlot || !form) return;
		const measure = editSlot.movement.measure;
		const setCount = readNumber(form.setCount);
		const value = readNumber(form.value);
		const hold = readNumber(form.hold);
		const distance = readNumber(form.distance);
		const weight = hasNoLoad(editSlot.movement)
			? 0
			: (readNumber(form.weight) ?? 0);
		const problem =
			setCount === null ||
			Number.isNaN(setCount) ||
			!Number.isInteger(setCount) ||
			setCount < 1 ||
			setCount > 20
				? "Le nombre de séries est un entier de 1 à 20."
				: value === null
					? measure === "duration"
						? "Indique la durée en secondes."
						: "Indique le nombre de reps."
					: (countProblem(value, measure, true) ??
						(hold !== null &&
						(Number.isNaN(hold) ||
							!Number.isInteger(hold) ||
							hold < 1 ||
							hold > 3600)
							? "la tenue est un nombre entier de secondes, de 1 à 3 600."
							: distance !== null && (Number.isNaN(distance) || distance <= 0)
								? "la distance est un nombre de mètres positif."
								: loadProblem(weight)));
		if (problem) {
			setFormProblem(problem.replace(/^./, (c) => c.toUpperCase()));
			return;
		}
		// Only the load changed: each set keeps its own values
		const before = entryOf(editSlot);
		const initial = formOf(before);
		const setsKept =
			form.setCount === initial.setCount &&
			form.value === initial.value &&
			form.hold === initial.hold &&
			form.distance === initial.distance;
		setEntries((current) => ({
			...current,
			[editSlot.id]: setsKept
				? { ...before, weight }
				: uniformEntry({
						setCount: setCount as number,
						value: value as number,
						holdSeconds: hold,
						distanceM: distance,
						weight,
					}),
		}));
		// Changing what was done ticks it
		setChecked((current) =>
			current.includes(editSlot.id) ? current : [...current, editSlot.id],
		);
		setEditFor(null);
	};

	const handleFinish = () => {
		if (!session || !finishGuard.take()) return;
		const run = async () => {
			setIsFinishing(true);
			try {
				const completedAt = new Date().toISOString();
				const toSave = slots.filter(
					(slot) => checked.includes(slot.id) && !savedSlots.includes(slot.id),
				);
				for (const slot of toSave) {
					idsRef.current[slot.id] ??= randomUUID();
					const result = await withTimeout(
						saveExercise.mutateAsync({
							id: idsRef.current[slot.id],
							movementId: slot.movement_id,
							slotId: slot.id,
							sessionId: session.id,
							comment: "",
							effort: feel.effort,
							feel: feelToSave(feel.feel),
							sets: entrySets(quickSlot(slot), entryOf(slot), completedAt),
						}),
					);
					setSavedSlots((current) => [...current, slot.id]);
					trophiesRef.current = [
						...trophiesRef.current,
						...result.new_trophies,
					];
				}
				await finishing.markDone(session);
				const trophies = trophiesRef.current;
				// The trophies won and the records beaten, in one alert
				await celebrateSession({
					sessionId: session.id,
					trophyLines: trophies.map(
						(t) =>
							`${t.name} : ${trophyTitle(t.trophy_type)} (${t.description})`,
					),
					onDone: () => router.back(),
				});
			} catch (error) {
				Alert.alert(
					"Pas encore enregistré",
					`${errorMessage(error, "L’envoi a échoué.")} Les exercices cochés restent ici : réessaie quand tu as du réseau.`,
				);
			} finally {
				setIsFinishing(false);
				finishGuard.release();
			}
		};
		run();
	};

	if (sessionQuery.isLoading || programQuery.isLoading)
		return <ScreenLoading />;

	if (!session || sessionQuery.isError) {
		return (
			<ScreenMessage
				isAlert
				message="Impossible de charger cette routine."
				action={{ label: "Réessayer", onPress: () => sessionQuery.refetch() }}
			/>
		);
	}

	if (session.is_done) {
		return (
			<ScreenMessage
				message="Cette routine est terminée."
				action={{ label: "Fermer", onPress: () => router.back() }}
			/>
		);
	}

	if (!day || slots.length === 0) {
		return (
			<ScreenMessage message="Cette séance n’est liée à aucun jour du programme, ou ce jour n’a pas d’exercice." />
		);
	}

	const cuesSlot = slots.find((slot) => slot.id === cuesFor) ?? null;
	// The slot as the program writes it: its own movement and its alternatives, to pick one
	const variantSlot = baseSlots.find((slot) => slot.id === variantFor) ?? null;
	// A slot counts once ticked, logged before or saved by this screen, even if unticked while it saved
	const doneCount = slots.filter(
		(slot) =>
			checked.includes(slot.id) ||
			loggedSlots.has(slot.id) ||
			savedSlots.includes(slot.id),
	).length;

	return (
		<Screen
			keyboard
			contentContainerClassName="gap-3 pb-72"
			footer={
				<View className="absolute bottom-8 left-4 right-4">
					<View
						className={cn(
							SCREEN_CONTENT,
							"gap-3 rounded-card border border-border bg-background p-4",
						)}
					>
						<FeelPicker
							value={feel}
							onChange={setFeel}
							tolerance={sharedTolerance(slots.map((slot) => slot.tolerance))}
						/>
						<Button
							onPress={handleFinish}
							// Exercises already logged are enough: a routine whose last step failed can still end
							isDisabled={
								isFinishing ||
								(doneCount === 0 &&
									loggedSlots.size === 0 &&
									savedSlots.length === 0)
							}
						>
							{isFinishing ? (
								<ActivityIndicator size="small" />
							) : (
								<Button.Label>Terminer la routine</Button.Label>
							)}
						</Button>
					</View>
				</View>
			}
		>
			<View className="flex-row items-center justify-between">
				<Text className="text-lg font-semibold">{day.name}</Text>
				<Text className="text-sm text-muted">
					{doneCount}/{slots.length} fait{doneCount > 1 ? "s" : ""}
				</Text>
			</View>

			{slots.map((slot) => {
				// Logged before, or confirmed by this screen: no longer editable here
				const isLogged =
					loggedSlots.has(slot.id) || savedSlots.includes(slot.id);
				const isChecked = isLogged || checked.includes(slot.id);
				const entry = entryOf(slot);
				const measure = slot.movement.measure;
				const chrono = chronoSeconds(entry, measure);
				const edited = entries[slot.id] !== undefined;
				const base = baseSlots.find((item) => item.id === slot.id) ?? slot;
				const isPlaceVariant =
					placeSwaps[slot.id] !== undefined &&
					slot.movement_id === placeSwaps[slot.id];
				const variantLabel =
					alternativeDone(base.alternatives, slot.movement_id)?.label ?? null;
				const canChange = !isLogged && base.alternatives.length > 0;
				return (
					<View
						key={slot.id}
						className="gap-3 rounded-card border border-border bg-surface p-4"
					>
						<View className="flex-row items-center gap-3">
							<Pressable
								onPress={() => toggle(slot.id)}
								disabled={isLogged}
								accessibilityRole="checkbox"
								accessibilityState={{ checked: isChecked, disabled: isLogged }}
								accessibilityLabel={`${slot.movement.name} fait`}
								hitSlop={8}
							>
								{isChecked ? (
									<View className="size-7 items-center justify-center rounded-full bg-accent">
										<CheckIcon
											size={18}
											color={themeColors.accentForeground}
											strokeWidth={2.5}
										/>
									</View>
								) : (
									<CircleIcon size={28} color={themeColors.mutedForeground} />
								)}
							</Pressable>
							<View className="flex-1">
								<Text
									className={cn(
										"text-base font-semibold",
										isChecked && "text-muted",
									)}
								>
									{slot.movement.name}
								</Text>
								<Pressable
									onPress={() => openEdit(slot)}
									disabled={isLogged}
									accessibilityRole="button"
									accessibilityHint="Modifier ce qui a été fait"
									className="flex-row items-center gap-1"
								>
									<Text className="text-sm text-muted">
										{isLogged
											? "Déjà noté dans cette séance"
											: edited
												? entryText(entry, measure)
												: slotDoseLine(slot, measure, {
														unilateral: slot.movement.unilateral,
														rest: false,
													})}
									</Text>
									{!isLogged && (
										<PencilIcon size={12} color={themeColors.mutedForeground} />
									)}
								</Pressable>
								{(isPlaceVariant || canChange) && (
									<View className="mt-1 flex-row flex-wrap items-center gap-2">
										{isPlaceVariant && place && (
											<View className="rounded-full bg-accent-soft px-2 py-0.5">
												<Text className="text-xs font-medium text-accent-soft-foreground">
													{variantBadge(place.name)}
												</Text>
											</View>
										)}
										{variantLabel && (
											<Text className="text-xs text-muted">{variantLabel}</Text>
										)}
										{canChange && (
											<Pressable
												onPress={() => setVariantFor(slot.id)}
												accessibilityRole="button"
												accessibilityLabel={`Changer d’exercice pour ${slot.movement.name}`}
												hitSlop={6}
											>
												<Text className="text-xs font-medium text-accent-soft-foreground">
													Changer
												</Text>
											</Pressable>
										)}
									</View>
								)}
							</View>
						</View>
						{!isLogged &&
							(chrono !== null || hasCues(slot.cues, slot.note)) && (
								<View className="flex-row gap-2">
									{chrono !== null && (
										<Button
											size="sm"
											variant={chronoFor === slot.id ? "primary" : "secondary"}
											onPress={() =>
												setChronoFor((current) =>
													current === slot.id ? null : slot.id,
												)
											}
										>
											<TimerIcon
												size={14}
												color={
													chronoFor === slot.id
														? themeColors.accentForeground
														: themeColors.foreground
												}
											/>
											<Button.Label>Chrono</Button.Label>
										</Button>
									)}
									{hasCues(slot.cues, slot.note) && (
										<Button
											size="sm"
											variant="ghost"
											onPress={() => setCuesFor(slot.id)}
										>
											<InfoIcon size={14} color={themeColors.foreground} />
											<Button.Label>Consignes</Button.Label>
										</Button>
									)}
								</View>
							)}
						{chronoFor === slot.id && chrono !== null && (
							<TimerCompact
								durationSeconds={chrono}
								label={
									entry.sets.some((set) => set.holdSeconds) ? "Tenue" : "Chrono"
								}
							/>
						)}
					</View>
				);
			})}

			<Sheet
				isOpen={variantSlot !== null}
				onClose={() => setVariantFor(null)}
				title="Exercice fait aujourd’hui"
			>
				{variantSlot && (
					<View className="gap-2">
						{[
							variantSlot.movement,
							...variantSlot.alternatives.map((a) => a.movement),
						].map((option) => {
							const possible = !place || availableAt(option.equipment, place);
							const isCurrent = option.id === movementIdOf(variantSlot);
							return (
								<Pressable
									key={option.id}
									onPress={() => pickMovement(variantSlot.id, option.id)}
									accessibilityRole="button"
									accessibilityState={{ selected: isCurrent }}
									className={cn(
										"rounded-xl border p-3",
										isCurrent ? "border-accent bg-accent-soft" : "border-border",
									)}
								>
									<Text className="font-medium">{option.name}</Text>
									{!possible && place && (
										<Text className="text-xs text-muted">
											Pas le matériel à {place.name}
										</Text>
									)}
								</Pressable>
							);
						})}
					</View>
				)}
			</Sheet>

			<CuesSheet
				title={cuesSlot?.movement.name ?? ""}
				slot={
					cuesSlot
						? {
								cues: cuesSlot.cues,
								note: cuesSlot.note,
								dose: slotDoseLine(cuesSlot, cuesSlot.movement.measure, {
									unilateral: cuesSlot.movement.unilateral,
								}),
							}
						: null
				}
				onClose={() => setCuesFor(null)}
			/>

			<Sheet
				isOpen={editSlot !== null}
				onClose={() => setEditFor(null)}
				title={editSlot?.movement.name}
			>
				{editSlot && form && (
					<View className="gap-3">
						<View className="flex-row gap-3">
							<View className="flex-1">
								<Text className="mb-1 text-sm text-muted">Séries</Text>
								<Input
									variant="secondary"
									value={form.setCount}
									onChangeText={(setCount) => setForm({ ...form, setCount })}
									keyboardType="number-pad"
									maxLength={2}
									accessibilityLabel="Nombre de séries"
								/>
							</View>
							<View className="flex-1">
								<Text className="mb-1 text-sm text-muted">
									{editSlot.movement.measure === "duration"
										? "Durée (s)"
										: "Reps"}
								</Text>
								<Input
									variant="secondary"
									value={form.value}
									onChangeText={(value) => setForm({ ...form, value })}
									keyboardType="number-pad"
									maxLength={COUNT_MAX_LENGTH}
									accessibilityLabel={
										editSlot.movement.measure === "duration"
											? "Durée en secondes"
											: "Répétitions par série"
									}
								/>
							</View>
						</View>
						<View className="flex-row gap-3">
							{editSlot.movement.measure === "reps" && (
								<View className="flex-1">
									<Text className="mb-1 text-sm text-muted">Tenue (s)</Text>
									<Input
										variant="secondary"
										value={form.hold}
										onChangeText={(hold) => setForm({ ...form, hold })}
										keyboardType="number-pad"
										maxLength={4}
										placeholder="—"
										accessibilityLabel="Tenue de chaque rep en secondes"
									/>
								</View>
							)}
							<View className="flex-1">
								<Text className="mb-1 text-sm text-muted">Distance (m)</Text>
								<Input
									variant="secondary"
									value={form.distance}
									onChangeText={(distance) => setForm({ ...form, distance })}
									keyboardType="decimal-pad"
									maxLength={7}
									placeholder="—"
									accessibilityLabel="Distance en mètres"
								/>
							</View>
							{!hasNoLoad(editSlot.movement) && (
								<View className="flex-1">
									<Text className="mb-1 text-sm text-muted">Charge (kg)</Text>
									<Input
										variant="secondary"
										value={form.weight}
										onChangeText={(weight) => setForm({ ...form, weight })}
										keyboardType="decimal-pad"
										maxLength={LOAD_MAX_LENGTH}
										placeholder="0"
										accessibilityLabel="Charge en kilos"
									/>
								</View>
							)}
						</View>
						<FormError message={formProblem ?? undefined} />
						<Button onPress={saveEdit}>
							<Button.Label>Valider</Button.Label>
						</Button>
					</View>
				)}
			</Sheet>
		</Screen>
	);
}
