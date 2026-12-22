import { Host, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Input, TextArea } from "heroui-native";
import { Minus, Plus } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { Chip } from "@/components/chip";
import { Fold } from "@/components/fold-row";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { VariantDoses } from "@/components/variant-dose-sheet";
import { MovementPicker } from "@/components/movement-picker";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { issueFor, isSameForm, parseOptional } from "@/lib/form";
import { slotWithMovementSettings } from "@/lib/movement-settings";
import { useMovementSettings, useMovements } from "@/lib/queries/movements";
import {
	CUE_KEYS,
	CUE_LABELS,
	CUE_MAX_LENGTH,
	cuesToSave,
	readCues,
	type CueKey,
} from "@/lib/program/cues";
import { defaultRange } from "@/lib/program/default-prescription";
import { loadText, parsedSet, slotFormIssues } from "@/lib/program/slot-form";
import { useProgram, useSaveSlot } from "@/lib/queries/programs";
import {
	readTolerance,
	TOLERANCE_LIMITS,
	toleranceToSave,
} from "@/lib/session/tolerance";
import type {
	FinisherKind,
	LoadRule,
	ProgressionRule,
	Slot,
} from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

const PROGRESSION_RULES: {
	value: ProgressionRule;
	label: string;
	help: string;
}[] = [
	{
		value: "all_sets",
		label: "Toutes les séries",
		help: "La charge monte quand toutes les séries sont dans le haut de la fourchette.",
	},
	{
		value: "per_set",
		label: "Série par série",
		help: "Chaque série monte dès qu’elle atteint le haut de sa fourchette.",
	},
	{
		value: "volume_then_load",
		label: "Reps puis charge",
		help: "Une rep de plus par série jusqu’au haut de la fourchette, puis la charge monte et les reps repartent du bas.",
	},
	{
		value: "duration",
		label: "Durée",
		help: "Quand chaque série tient sa durée, toutes montent du pas choisi.",
	},
	{
		value: "manual",
		label: "Manuelle",
		help: "L’app reprend les charges de la dernière fois.",
	},
];

/** The duration rule's step when none is set yet */
const DEFAULT_STEP = "5";

const LOAD_RULES: { value: LoadRule; label: string; unit: string | null }[] = [
	{ value: "same", label: "Même charge", unit: null },
	{ value: "percent", label: "En %", unit: "%" },
	{ value: "step", label: "En kg", unit: "kg" },
];

type SetForm = {
	repMin: string;
	repMax: string;
	loadRule: LoadRule;
	loadValue: string;
	restSeconds: string;
	label: string | null;
	holdSeconds: string;
	distanceM: string;
};

type FormState = {
	progressionRule: ProgressionRule;
	/** The duration rule: seconds added, as typed */
	progressionStep: string;
	restSeconds: string;
	restPerSide: boolean;
	tempo: string;
	note: string;
	supersetWith: string | null;
	isKeyLift: boolean;
	finisherKind: FinisherKind | null;
	finisherCount: string;
	finisherLoadStep: string;
	finisherRestSeconds: string;
	finisherMovementId: string | null;
	/** The « Consignes », one text per part */
	cues: Record<CueKey, string>;
	effortCap: string;
	/** The effort tolerance (lib/session/tolerance.ts), as typed */
	tolerancePainMax: string;
	toleranceRecoveryMinutes: string;
	toleranceNextDay: boolean;
	toleranceConsequence: string;
	sets: SetForm[];
};

const FINISHERS: { value: FinisherKind | null; label: string; help: string }[] =
	[
		{ value: null, label: "Aucun", help: "" },
		{
			value: "drop_sets",
			label: "Drop sets",
			help: "Après la dernière série, la charge baisse et tu enchaînes sans repos.",
		},
		{
			value: "cheat_reps",
			label: "Reps trichées",
			help: "Quelques reps de plus après l’échec, avec un peu d’élan. Exercices d’isolation seulement.",
		},
		{
			value: "switch",
			label: "Switch",
			help: "Après l’échec, tu passes sans repos sur un exercice plus facile qui travaille le même muscle.",
		},
		{
			value: "mini_sets",
			label: "Mini-séries",
			help: "De courtes séries séparées d’une dizaine de secondes, comptées comme une seule.",
		},
	];

/** The folded part of the form a problem is in; null when its field is always shown */
function foldOf(field: string): "progression" | "advanced" | null {
	if (field === "progression-step") return "progression";
	return ["finisher", "finisher-movement", "effort-cap", "tolerance"].includes(
		field,
	)
		? "advanced"
		: null;
}

function formFromSlot(slot: Slot, daySlots: Slot[]): FormState {
	const partner = slot.superset_group
		? daySlots.find(
				(s) => s.id !== slot.id && s.superset_group === slot.superset_group,
			)
		: undefined;
	const sets = [...slot.set_prescriptions].sort(
		(a, b) => a.position - b.position,
	);
	const cues = readCues(slot.cues);
	// undefined: a program read back from an older build's device copy has no tolerance
	const tolerance = readTolerance(slot.tolerance);
	return {
		progressionRule: slot.progression_rule,
		progressionStep: slot.progression_step?.toString() ?? DEFAULT_STEP,
		restSeconds: slot.rest_seconds?.toString() ?? "",
		restPerSide: slot.rest_per_side,
		tempo: slot.tempo ?? "",
		note: slot.note ?? "",
		supersetWith: partner?.id ?? null,
		isKeyLift: slot.is_key_lift,
		finisherKind: slot.finisher_kind,
		finisherCount: slot.finisher_count?.toString() ?? "",
		finisherLoadStep: loadText(slot.finisher_load_step),
		finisherRestSeconds: slot.finisher_rest_seconds?.toString() ?? "",
		finisherMovementId: slot.finisher_movement_id,
		cues: Object.fromEntries(
			CUE_KEYS.map((key) => [key, cues[key] ?? ""]),
		) as Record<CueKey, string>,
		effortCap:
			// == null: a program read back from an older build's device copy has no such field
			slot.effort_cap == null ? "" : String(slot.effort_cap).replace(".", ","),
		tolerancePainMax:
			tolerance?.pain_max === undefined
				? ""
				: String(tolerance.pain_max).replace(".", ","),
		toleranceRecoveryMinutes: tolerance?.recovery_minutes?.toString() ?? "",
		toleranceNextDay: tolerance?.next_day ?? false,
		toleranceConsequence: tolerance?.consequence ?? "",
		sets: (sets.length > 0
			? sets
			: [
					{
						// 8-12 reps, or 30-45 s for a timed movement, like a slot added to a day
						rep_min: defaultRange(slot.movement.measure).min,
						rep_max: defaultRange(slot.movement.measure).max,
						load_rule: "none",
						load_value: null,
						rest_seconds: null,
						label: null,
						hold_seconds: null,
						distance_m: null,
					},
				]
		).map((p) => ({
			repMin: p.rep_min?.toString() ?? "",
			repMax: p.rep_max?.toString() ?? "",
			loadRule: (p.load_rule === "none" ? "same" : p.load_rule) as LoadRule,
			loadValue: loadText(p.load_value),
			restSeconds: p.rest_seconds?.toString() ?? "",
			label: p.label,
			holdSeconds: p.hold_seconds?.toString() ?? "",
			distanceM:
				p.distance_m == null ? "" : String(p.distance_m).replace(".", ","),
		})),
	};
}

// Settings of a slot: its sets (rep range, hold of each rep, distance, load relative to the previous
// set, rest), the progression rule, the rest, a superset partner, tempo, the « Consignes » part by part,
// the effort cap, the effort tolerance and the note. Terms follow GLOSSARY.md.
export default function SlotSettings() {
	const { id, programId } = useLocalSearchParams<{
		id: string;
		programId: string;
	}>();
	const router = useRouter();
	const themeColors = useThemeColors();
	// The program being edited on the program screen, active or not
	const programQuery = useProgram(programId ?? null);
	const saveSlot = useSaveSlot();
	const movementsQuery = useMovements();

	const day =
		programQuery.data?.program_days.find((d) =>
			d.slots.some((s) => s.id === id),
		) ?? null;
	const settingsQuery = useMovementSettings();
	const daySlot = day?.slots.find((s) => s.id === id) ?? null;
	// "Repos après chaque côté" follows the user's setting for a library movement
	const slot = daySlot
		? slotWithMovementSettings(daySlot, settingsQuery.data ?? new Map())
		: null;
	const otherSlots = day?.slots.filter((s) => s.id !== id) ?? [];

	const [form, setForm] = useState<FormState | null>(null);
	// The form as loaded, to know whether it changed
	const [initialForm, setInitialForm] = useState<FormState | null>(null);
	const [filledFrom, setFilledFrom] = useState<Slot | null>(null);
	// Problems are shown once a save was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);
	const scroll = useFormScroll();
	const [openFolds, setOpenFolds] = useState({
		progression: false,
		advanced: false,
	});
	const [showDetails, setShowDetails] = useState(false);
	// The problem to scroll to once its fold is open and laid out
	const [toReveal, setToReveal] = useState<string | null>(null);

	useEffect(() => {
		if (toReveal === null) return;
		const frame = requestAnimationFrame(() => {
			scroll.reveal(toReveal);
			setToReveal(null);
		});
		return () => cancelAnimationFrame(frame);
	}, [toReveal]);

	const isDirty = form !== null && !isSameForm(form, initialForm);
	const guard = useUnsavedChangesGuard(isDirty);
	const issues = submitted && form ? slotFormIssues(form) : [];

	// Compared on the loaded row: the slot with settings is a new object each render. A refetch does
	// not overwrite changes being made.
	if (slot && daySlot && day && daySlot !== filledFrom && !isDirty) {
		const loaded = formFromSlot(slot, day.slots);
		setFilledFrom(daySlot);
		setForm(loaded);
		setInitialForm(loaded);
	}

	const updateSet = (index: number, changes: Partial<SetForm>) =>
		setForm((prev) =>
			prev
				? {
						...prev,
						sets: prev.sets.map((s, i) =>
							i === index ? { ...s, ...changes } : s,
						),
					}
				: prev,
		);

	const addSet = () =>
		setForm((prev) =>
			prev
				? {
						...prev,
						sets: [
							...prev.sets,
							{
								...(prev.sets[prev.sets.length - 1] ?? {
									repMin: String(defaultRange(slot?.movement.measure).min),
									repMax: String(defaultRange(slot?.movement.measure).max),
									loadValue: "",
									restSeconds: "",
									holdSeconds: "",
									distanceM: "",
								}),
								loadRule: "same",
								label: null,
							},
						],
					}
				: prev,
		);

	const removeSet = (index: number) =>
		setForm((prev) =>
			prev && prev.sets.length > 1
				? { ...prev, sets: prev.sets.filter((_, i) => i !== index) }
				: prev,
		);

	const handleSave = () => {
		if (!form || !slot || saveSlot.isPending) return;
		const found = slotFormIssues(form);
		if (found.length > 0) {
			setSubmitted(true);
			// A set's problem focuses the input it is about
			if (found[0].input) setShowDetails(true);
			const fold = foldOf(found[0].field);
			if (fold) setOpenFolds({ ...openFolds, [fold]: true });
			setToReveal(found[0].input ?? found[0].field);
			return;
		}
		const restSeconds = parseOptional(form.restSeconds);
		const sets = form.sets.map((s, i) => ({
			...parsedSet(s, i),
			label: s.label,
		}));
		saveSlot.mutate(
			{
				slotId: slot.id,
				settings: {
					progressionRule: form.progressionRule,
					progressionStep:
						form.progressionRule === "duration"
							? parseOptional(form.progressionStep)
							: null,
					restSeconds,
					// Unknown settings (offline, nothing cached): keep the choice rather than reset it
					restPerSide: settingsQuery.isSuccess
						? slot.movement.unilateral && form.restPerSide
						: form.restPerSide,
					tempo: form.tempo,
					note: form.note,
					cues: cuesToSave(form.cues),
					effortCap: parseOptional(form.effortCap),
					tolerance: toleranceToSave({
						pain_max: parseOptional(form.tolerancePainMax) ?? undefined,
						recovery_minutes:
							parseOptional(form.toleranceRecoveryMinutes) ?? undefined,
						next_day: form.toleranceNextDay || undefined,
						consequence: form.toleranceConsequence,
					}),
					supersetWith: form.supersetWith,
					isKeyLift: form.isKeyLift,
					finisher: form.finisherKind
						? {
								kind: form.finisherKind,
								count: parseOptional(form.finisherCount),
								loadStep: parseOptional(form.finisherLoadStep),
								restSeconds: parseOptional(form.finisherRestSeconds),
								movementId: form.finisherMovementId,
							}
						: null,
				},
				sets,
			},
			{
				onSuccess: () => guard.leave(() => router.back()),
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer l’exercice."),
					),
			},
		);
	};

	if (programQuery.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator size="large" color={themeColors.mutedForeground} />
			</View>
		);
	}

	if (!slot || !form) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					Exercice introuvable dans ton programme.
				</Text>
			</View>
		);
	}

	// A set's load, hold and distance: asked for, unless one is already set
	const withDetails =
		showDetails ||
		form.sets.some(
			(set) =>
				set.holdSeconds !== "" ||
				set.distanceM !== "" ||
				(set.loadRule !== "same" && set.loadValue !== ""),
		);
	const cueCount = CUE_KEYS.filter((key) => form.cues[key].trim()).length;
	const rule = PROGRESSION_RULES.find((r) => r.value === form.progressionRule);
	// A timed movement's range is in seconds
	const isTimed = slot.movement.measure === "duration";
	const finisher = FINISHERS.find((f) => f.value === form.finisherKind);
	const switchMovement =
		(movementsQuery.data ?? []).find((m) => m.id === form.finisherMovementId) ??
		null;

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				canSave={isDirty}
				isSaving={saveSlot.isPending}
				onSave={handleSave}
				onCancel={() => router.back()}
			/>
			<View>
				<Text className="text-2xl font-semibold">{slot.movement.name}</Text>
				<Text className="text-sm text-muted">{day?.name}</Text>
			</View>

			<View className="gap-3">
				<Text className="text-lg font-semibold">Séries</Text>
				{form.sets.map((set, index) => {
					const loadRule = LOAD_RULES.find((r) => r.value === set.loadRule);
					return (
						<View
							key={index}
							ref={scroll.field(
								`set:${index}`,
								`set:${index}:repMin`,
								`set:${index}:repMax`,
								`set:${index}:rest`,
								`set:${index}:load`,
								`set:${index}:hold`,
								`set:${index}:distance`,
							)}
							className="rounded-xl border border-border bg-surface p-3 gap-3"
						>
							<View className="flex-row items-center justify-between">
								<Text className="font-medium">Série {index + 1}</Text>
								{form.sets.length > 1 && (
									<Pressable
										onPress={() => removeSet(index)}
										accessibilityRole="button"
										accessibilityLabel={`Supprimer la série ${index + 1}`}
										className="p-2 rounded-lg bg-default"
									>
										<Minus size={16} color={themeColors.destructive} />
									</Pressable>
								)}
							</View>
							<View className="flex-row items-center gap-2">
								<View className="flex-1">
									<Text className="text-xs text-muted mb-1">
										{isTimed ? "Sec min" : "Reps min"}
									</Text>
									<Input
										variant="secondary"
										ref={scroll.input(`set:${index}:repMin`)}
										value={set.repMin}
										onChangeText={(repMin) => updateSet(index, { repMin })}
										keyboardType="number-pad"
										placeholder="8"
									/>
								</View>
								<View className="flex-1">
									<Text className="text-xs text-muted mb-1">
										{isTimed ? "Sec max" : "Reps max"}
									</Text>
									<Input
										variant="secondary"
										ref={scroll.input(`set:${index}:repMax`)}
										value={set.repMax}
										onChangeText={(repMax) => updateSet(index, { repMax })}
										keyboardType="number-pad"
										placeholder="12"
									/>
								</View>
								<View className="flex-1">
									<Text className="text-xs text-muted mb-1">Repos (s)</Text>
									<Input
										variant="secondary"
										ref={scroll.input(`set:${index}:rest`)}
										value={set.restSeconds}
										onChangeText={(restSeconds) =>
											updateSet(index, { restSeconds })
										}
										keyboardType="number-pad"
										placeholder={form.restSeconds || "90"}
									/>
								</View>
							</View>
							{withDetails && (
								<View className="flex-row items-center gap-2">
									{!isTimed && (
										<View className="flex-1">
											<Text className="text-xs text-muted mb-1">
												Tenue par rep (s)
											</Text>
											<Input
												variant="secondary"
												ref={scroll.input(`set:${index}:hold`)}
												value={set.holdSeconds}
												onChangeText={(holdSeconds) =>
													updateSet(index, { holdSeconds })
												}
												keyboardType="number-pad"
												placeholder="—"
											/>
										</View>
									)}
									<View className="flex-1">
										<Text className="text-xs text-muted mb-1">
											Distance (m)
										</Text>
										<Input
											variant="secondary"
											ref={scroll.input(`set:${index}:distance`)}
											value={set.distanceM}
											onChangeText={(distanceM) =>
												updateSet(index, { distanceM })
											}
											keyboardType="decimal-pad"
											placeholder="—"
										/>
									</View>
								</View>
							)}
							{withDetails && index > 0 && (
								<View className="gap-2">
									<Text className="text-xs text-muted">
										Charge par rapport à la série précédente
									</Text>
									<View className="flex-row flex-wrap gap-2">
										{LOAD_RULES.map((option) => (
											<Chip
												key={option.value}
												label={option.label}
												isSelected={set.loadRule === option.value}
												onPress={() =>
													updateSet(index, { loadRule: option.value })
												}
											/>
										))}
									</View>
									{loadRule?.unit && (
										<View className="flex-row items-center gap-2">
											<View className="w-28">
												<Input
													variant="secondary"
													ref={scroll.input(`set:${index}:load`)}
													value={set.loadValue}
													onChangeText={(loadValue) =>
														updateSet(index, { loadValue })
													}
													keyboardType="numbers-and-punctuation"
													placeholder={
														set.loadRule === "percent" ? "-10" : "2,5"
													}
												/>
											</View>
											<Text className="text-muted">
												{loadRule.unit} (négatif = plus léger)
											</Text>
										</View>
									)}
								</View>
							)}
							<FormError message={issueFor(issues, `set:${index}`)} />
						</View>
					);
				})}
				{!withDetails && (
					<Button
						variant="ghost"
						size="sm"
						className="self-start"
						onPress={() => setShowDetails(true)}
					>
						<Button.Label>Régler charge, tenue et distance</Button.Label>
					</Button>
				)}
				<Button variant="secondary" onPress={addSet}>
					<Button.Icon icon={Plus} />
					<Button.Label>Ajouter une série</Button.Label>
				</Button>
			</View>

			<View ref={scroll.field("rest")} className="gap-2">
				<Text className="text-lg font-semibold">Repos</Text>
				<View className="flex-row items-center gap-2">
					<View className="w-28">
						<Input
							ref={scroll.input("rest")}
							isInvalid={issueFor(issues, "rest") !== null}
							value={form.restSeconds}
							onChangeText={(restSeconds) => setForm({ ...form, restSeconds })}
							keyboardType="number-pad"
							placeholder="90"
						/>
					</View>
					<Text className="text-muted">secondes après chaque série</Text>
				</View>
				<FormError message={issueFor(issues, "rest")} />
				{slot.movement.unilateral && (
					<View className="flex-row items-center justify-between">
						<Text className="text-sm">Repos après chaque côté</Text>
						<Host matchContents>
							<Switch
								value={form.restPerSide}
								onValueChange={(restPerSide: boolean) =>
									setForm({ ...form, restPerSide })
								}
							/>
						</Host>
					</View>
				)}
			</View>

			<View className="gap-2">
				<Text className="text-lg font-semibold">Note</Text>
				<TextArea
					value={form.note}
					onChangeText={(note) => setForm({ ...form, note })}
					placeholder="Réglages, consignes d’exécution…"
				/>
			</View>
			{/* What can wait: each opens in place, and says what it holds without being opened */}
			<View className="rounded-card bg-surface px-4">
				<Fold
					title="Consignes"
					summary={
						cueCount === 0
							? "Aucune"
							: `${cueCount} sur ${CUE_KEYS.length} remplies`
					}
					isFirst
				>
					<View className="gap-3">
						{CUE_KEYS.map((key) => (
							<View key={key} className="gap-1">
								<Text className="text-sm font-medium">{CUE_LABELS[key]}</Text>
								<TextArea
									value={form.cues[key]}
									onChangeText={(text) =>
										setForm({ ...form, cues: { ...form.cues, [key]: text } })
									}
									maxLength={CUE_MAX_LENGTH}
									accessibilityLabel={CUE_LABELS[key]}
								/>
							</View>
						))}
					</View>
				</Fold>
				<Fold
					title="Progression"
					summary={rule?.label}
					isOpen={openFolds.progression}
					onToggle={(progression) =>
						setOpenFolds({ ...openFolds, progression })
					}
				>
					<View className="gap-2">
						<View className="flex-row flex-wrap gap-2">
							{PROGRESSION_RULES.filter(
								// « Durée » raises seconds: only for a timed movement (or a rule already set)
								(option) =>
									option.value !== "duration" ||
									isTimed ||
									form.progressionRule === "duration",
							).map((option) => (
								<Chip
									key={option.value}
									label={option.label}
									isSelected={form.progressionRule === option.value}
									onPress={() =>
										setForm({ ...form, progressionRule: option.value })
									}
								/>
							))}
						</View>
						{rule && <Text className="text-sm text-muted">{rule.help}</Text>}
						{form.progressionRule === "duration" && (
							<View ref={scroll.field("progression-step")} className="gap-2">
								<View className="flex-row items-center gap-2">
									<Text className="text-muted">Monter de</Text>
									<View className="w-20">
										<Input
											ref={scroll.input("progression-step")}
											isInvalid={issueFor(issues, "progression-step") !== null}
											value={form.progressionStep}
											onChangeText={(progressionStep) =>
												setForm({ ...form, progressionStep })
											}
											keyboardType="number-pad"
											placeholder={DEFAULT_STEP}
										/>
									</View>
									<Text className="text-muted">secondes</Text>
								</View>
								<FormError message={issueFor(issues, "progression-step")} />
							</View>
						)}
					</View>
				</Fold>
				<Fold
					title="Avancé"
					summary={"Superset, échauffement, finisher, tempo, limites d’effort"}
					isOpen={openFolds.advanced}
					onToggle={(advanced) => setOpenFolds({ ...openFolds, advanced })}
				>
					<View className="gap-6">
						<View className="gap-2">
							<Text className="text-lg font-semibold">Superset</Text>
							<Text className="text-sm text-muted">
								Enchaîne cet exercice en alternance avec un autre du jour.
							</Text>
							<View className="flex-row flex-wrap gap-2">
								<Chip
									label="Aucun"
									isSelected={form.supersetWith === null}
									onPress={() => setForm({ ...form, supersetWith: null })}
								/>
								{otherSlots.map((other) => (
									<Chip
										key={other.id}
										label={other.movement.name}
										isSelected={form.supersetWith === other.id}
										onPress={() => setForm({ ...form, supersetWith: other.id })}
									/>
								))}
							</View>
						</View>

						<View className="flex-row items-center justify-between gap-4">
							<View className="flex-1">
								<Text className="text-lg font-semibold">Exercice clé</Text>
								<Text className="text-sm text-muted">
									La priorité du jour : la séance guidée propose un échauffement
									jusqu’à la première charge.
								</Text>
							</View>
							<Host matchContents>
								<Switch
									value={form.isKeyLift}
									onValueChange={(isKeyLift: boolean) =>
										setForm({ ...form, isKeyLift })
									}
								/>
							</Host>
						</View>

						<View ref={scroll.field("finisher")} className="gap-2">
							<Text className="text-lg font-semibold">Finisher</Text>
							<View className="flex-row flex-wrap gap-2">
								{FINISHERS.map((option) => (
									<Chip
										key={option.value ?? "none"}
										label={option.label}
										isSelected={form.finisherKind === option.value}
										onPress={() =>
											setForm({ ...form, finisherKind: option.value })
										}
									/>
								))}
							</View>
							{finisher?.help ? (
								<Text className="text-sm text-muted">{finisher.help}</Text>
							) : null}
							{(form.finisherKind === "drop_sets" ||
								form.finisherKind === "mini_sets") && (
								<View className="flex-row gap-2">
									<View className="flex-1">
										<Text className="text-xs text-muted mb-1">
											{form.finisherKind === "drop_sets"
												? "Drops"
												: "Mini-séries"}
										</Text>
										<Input
											variant="secondary"
											value={form.finisherCount}
											onChangeText={(finisherCount) =>
												setForm({ ...form, finisherCount })
											}
											keyboardType="number-pad"
											placeholder={
												form.finisherKind === "drop_sets" ? "2" : "3"
											}
										/>
									</View>
									{form.finisherKind === "drop_sets" ? (
										<View className="flex-1">
											<Text className="text-xs text-muted mb-1">
												kg en moins (vide : −20 %)
											</Text>
											<Input
												variant="secondary"
												value={form.finisherLoadStep}
												onChangeText={(finisherLoadStep) =>
													setForm({ ...form, finisherLoadStep })
												}
												keyboardType="decimal-pad"
												placeholder="4"
											/>
										</View>
									) : (
										<View className="flex-1">
											<Text className="text-xs text-muted mb-1">Pause (s)</Text>
											<Input
												variant="secondary"
												value={form.finisherRestSeconds}
												onChangeText={(finisherRestSeconds) =>
													setForm({ ...form, finisherRestSeconds })
												}
												keyboardType="number-pad"
												placeholder="10"
											/>
										</View>
									)}
								</View>
							)}
							<FormError message={issueFor(issues, "finisher")} />
							{form.finisherKind === "switch" && (
								<View ref={scroll.field("finisher-movement")} className="gap-2">
									<Text className="text-sm">
										Enchaîner sur :{" "}
										<Text className="font-medium">
											{switchMovement?.name ?? "à choisir"}
										</Text>
									</Text>
									<View>
										<MovementPicker
											movements={movementsQuery.data ?? []}
											selectedId={form.finisherMovementId}
											onPick={(m) =>
												setForm({ ...form, finisherMovementId: m.id })
											}
										/>
									</View>
									<FormError message={issueFor(issues, "finisher-movement")} />
								</View>
							)}
						</View>

						<View className="gap-2">
							<Text className="text-lg font-semibold">Tempo</Text>
							<Input
								value={form.tempo}
								onChangeText={(tempo) => setForm({ ...form, tempo })}
								placeholder="3010"
							/>
						</View>

						<View ref={scroll.field("effort-cap")} className="gap-2">
							<Text className="text-lg font-semibold">Plafond d’effort</Text>
							<View className="flex-row items-center gap-2">
								<View className="w-28">
									<Input
										ref={scroll.input("effort-cap")}
										isInvalid={issueFor(issues, "effort-cap") !== null}
										value={form.effortCap}
										onChangeText={(effortCap) =>
											setForm({ ...form, effortCap })
										}
										keyboardType="decimal-pad"
										placeholder="—"
										accessibilityLabel="Plafond d’effort sur 10"
									/>
								</View>
								<Text className="text-muted">sur 10, affiché avec la dose</Text>
							</View>
							<FormError message={issueFor(issues, "effort-cap")} />
						</View>

						<View ref={scroll.field("tolerance")} className="gap-3">
							<View>
								<Text className="text-lg font-semibold">Tolérance</Text>
								<Text className="text-sm text-muted">
									Tes limites pour cet exercice, comparées au ressenti noté en
									séance. Toutes sont facultatives.
								</Text>
							</View>
							<View className="flex-row items-center gap-2">
								<View className="w-28">
									<Input
										ref={scroll.input("tolerance")}
										isInvalid={issueFor(issues, "tolerance") !== null}
										value={form.tolerancePainMax}
										onChangeText={(tolerancePainMax) =>
											setForm({ ...form, tolerancePainMax })
										}
										keyboardType="decimal-pad"
										placeholder="—"
										accessibilityLabel="Douleur locale tolérée sur 10"
									/>
								</View>
								<Text className="text-muted">
									douleur locale au plus, sur 10
								</Text>
							</View>
							<View className="flex-row items-center gap-2">
								<View className="w-28">
									<Input
										isInvalid={issueFor(issues, "tolerance") !== null}
										value={form.toleranceRecoveryMinutes}
										onChangeText={(toleranceRecoveryMinutes) =>
											setForm({ ...form, toleranceRecoveryMinutes })
										}
										keyboardType="number-pad"
										placeholder="—"
										accessibilityLabel="Minutes pour revenir au calme"
									/>
								</View>
								<Text className="text-muted">minutes au plus pour revenir</Text>
							</View>
							<FormError message={issueFor(issues, "tolerance")} />
							<View className="flex-row items-center justify-between gap-4">
								<Text className="flex-1 text-sm">
									Pas plus forte le lendemain
								</Text>
								<Host matchContents>
									<Switch
										value={form.toleranceNextDay}
										onValueChange={(toleranceNextDay: boolean) =>
											setForm({ ...form, toleranceNextDay })
										}
									/>
								</Host>
							</View>
							<View className="gap-1">
								<Text className="text-sm font-medium">Si c’est dépassé</Text>
								<TextArea
									value={form.toleranceConsequence}
									onChangeText={(toleranceConsequence) =>
										setForm({ ...form, toleranceConsequence })
									}
									maxLength={TOLERANCE_LIMITS.consequenceMaxLength}
									placeholder="Ce que tu as prévu de faire"
									accessibilityLabel="Ce que tu as prévu si la tolérance est dépassée"
								/>
							</View>
						</View>
					</View>
				</Fold>
			</View>

			{daySlot && <VariantDoses slot={daySlot} />}
		</FormScreen>
	);
}
