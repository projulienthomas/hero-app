import { Host, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import { Trash2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Image } from "@/components/image";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";
import { errorMessage } from "@/lib/errors";
import { issueFor, isSameForm, parseOptional } from "@/lib/form";
import { formatNumber } from "@/lib/journal/values";
import { movementFormIssues } from "@/lib/movement-form";
import { muscleLabel } from "@/lib/movement-library";
import {
	movementImageUrl,
	useCreateMovement,
	useDeleteMovement,
	useMovement,
	useMovements,
	useUpdateMovement,
} from "@/lib/queries/movements";
import type { LoadType, MovementMeasure } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

const LOAD_TYPES: { value: LoadType; label: string }[] = [
	{ value: "external", label: "Charge" },
	{ value: "bodyweight_plus", label: "Poids de corps + lest" },
	{ value: "assisted", label: "Assisté" },
	{ value: "none", label: "Sans charge" },
];

const MEASURES: { value: MovementMeasure; label: string }[] = [
	{ value: "reps", label: "Répétitions" },
	{ value: "duration", label: "Durée (secondes)" },
];

type FormState = {
	name: string;
	measure: MovementMeasure;
	notes: string;
	loadType: LoadType;
	increment: string;
	unilateral: boolean;
};

const EMPTY_FORM: FormState = {
	name: "",
	measure: "reps",
	notes: "",
	loadType: "external",
	increment: "",
	unilateral: false,
};

// A movement: how a load is moved, independent of any program. Prescriptions (sets, reps, rest) live
// in the program's slots.
export default function MovementEdit() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const { session } = useAuth();
	const themeColors = useThemeColors();

	const isCreating = id === "new";
	const movementQuery = useMovement(id, { enabled: !isCreating });
	const createMovement = useCreateMovement();
	const updateMovement = useUpdateMovement();
	const deleteMovement = useDeleteMovement();
	const movement = movementQuery.data ?? null;
	const movementsQuery = useMovements();
	// The names of the user's other movements: a second one with the same name is refused
	const takenNames = (movementsQuery.data ?? [])
		.filter((m) => m.owner_id !== null && m.id !== id)
		.map((m) => m.name);
	const isLoading = !isCreating && movementQuery.isLoading;
	const isSaving = createMovement.isPending || updateMovement.isPending;
	// Library movements are shared and read-only
	const isReadOnly = Boolean(movement && movement.owner_id === null);

	const [formState, setFormState] = useState<FormState>(EMPTY_FORM);
	// The form as loaded (or empty for a new one), to know whether it changed
	const [initialForm, setInitialForm] = useState<FormState>(EMPTY_FORM);
	// Problems are shown once a save was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);
	const scroll = useFormScroll();

	const isDirty = !isReadOnly && !isSameForm(formState, initialForm);
	const guard = useUnsavedChangesGuard(isDirty);
	const issues = submitted ? movementFormIssues(formState, takenNames) : [];

	// Fill the form from the loaded movement (again only if it actually changed), without overwriting
	// changes being made
	const [filledFrom, setFilledFrom] = useState<typeof movement>(null);
	if (movement && movement !== filledFrom && !isDirty) {
		const loaded: FormState = {
			name: movement.name,
			measure: movement.measure,
			notes: movement.notes ?? "",
			loadType: movement.load_type,
			increment:
				movement.increment_kg !== null
					? formatNumber(movement.increment_kg)
					: "",
			unilateral: movement.unilateral,
		};
		setFilledFrom(movement);
		setFormState(loaded);
		setInitialForm(loaded);
	}

	const handleSave = () => {
		if (isSaving) return;
		const found = movementFormIssues(formState, takenNames);
		if (found.length > 0) {
			setSubmitted(true);
			scroll.reveal(found[0].field);
			return;
		}
		const increment = parseOptional(formState.increment);

		const changes = {
			name: formState.name.trim(),
			notes: formState.notes.trim() || null,
			load_type: formState.loadType,
			measure: formState.measure,
			// No load: no load step either
			increment_kg: formState.loadType === "none" ? null : increment,
			unilateral: formState.unilateral,
		};

		if (isCreating) {
			if (!session) return;
			createMovement.mutate(
				{ ...changes, owner_id: session.user.id },
				{
					onSuccess: () => guard.leave(() => router.back()),
					onError: (error) =>
						Alert.alert(
							"Erreur",
							errorMessage(error, "Impossible de créer l’exercice."),
						),
				},
			);
			return;
		}

		if (!movement) return;
		updateMovement.mutate(
			{ id: movement.id, changes },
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

	const handleDelete = () => {
		if (!movement || isCreating) return;
		Alert.alert(
			`Supprimer « ${movement.name} » ?`,
			"Son historique, ses trophées et sa place dans le programme seront supprimés aussi. Action irréversible.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteMovement.mutate(movement.id, {
							// The movement is gone: back to the list, not to its sheet
							onSuccess: () =>
								guard.leave(() => router.dismissTo("/movements")),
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

	if (isLoading) {
		return (
			<View className="flex-1 bg-background items-center justify-center">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator size="large" color={themeColors.mutedForeground} />
			</View>
		);
	}

	if (!isCreating && !movement) {
		return (
			<View className="flex-1 bg-background items-center justify-center">
				<CloseHeader onClose={() => router.back()} />
				<Text>Exercice introuvable</Text>
			</View>
		);
	}

	return (
		<FormScreen scroll={scroll} contentContainerClassName="gap-4">
			{isReadOnly ? (
				<CloseHeader onClose={() => router.back()} />
			) : (
				<FormHeader
					title={isCreating ? "Nouvel exercice" : undefined}
					canSave={isCreating || isDirty}
					isSaving={isSaving}
					onSave={handleSave}
					onCancel={() => router.back()}
				/>
			)}
			{isCreating && (
				<Text className="text-sm text-muted">
					Les séries, répétitions et temps de repos se règlent dans le
					programme.
				</Text>
			)}
			{isReadOnly && movement && (
				<View className="gap-3">
					{movement.image_paths.length > 0 && (
						<View className="flex-row gap-2">
							{movement.image_paths.map((path) => (
								<Image
									key={path}
									source={{ uri: movementImageUrl(path) }}
									contentFit="cover"
									transition={150}
									className="aspect-square flex-1 rounded-lg bg-default"
								/>
							))}
						</View>
					)}
					{movement.primary_muscles.length > 0 && (
						<Text className="text-sm">
							Muscles :{" "}
							{[...movement.primary_muscles, ...movement.secondary_muscles]
								.map(muscleLabel)
								.join(", ")}
						</Text>
					)}
					<Text className="text-sm text-muted">
						Exercice de la bibliothèque : lecture seule.
					</Text>
				</View>
			)}

			<View ref={scroll.field("name")}>
				<Text className="text-sm font-medium mb-2">Nom</Text>
				<Input
					ref={scroll.input("name")}
					isInvalid={issueFor(issues, "name") !== null}
					value={formState.name}
					onChangeText={(name) => setFormState((prev) => ({ ...prev, name }))}
					placeholder="Développé incliné, barre"
					editable={!isReadOnly}
				/>
				<FormError message={issueFor(issues, "name")} />
			</View>

			<View>
				<Text className="text-sm font-medium mb-2">Se mesure en</Text>
				<View className="flex-row flex-wrap gap-2">
					{MEASURES.map((option) => (
						<Chip
							key={option.value}
							label={option.label}
							isSelected={formState.measure === option.value}
							onPress={() => {
								if (isReadOnly) return;
								const change = () =>
									setFormState((prev) => ({
										...prev,
										measure: option.value,
									}));
								// Logged sets keep the unit they were logged in
								if (
									movement &&
									movement.measure !== option.value &&
									formState.measure === movement.measure
								) {
									Alert.alert(
										"Changer la mesure ?",
										"Les séances déjà notées gardent leurs valeurs : les objectifs repartiront d’une calibration.",
										[
											{ text: "Annuler", style: "cancel" },
											{ text: "Changer", onPress: change },
										],
									);
									return;
								}
								change();
							}}
						/>
					))}
				</View>
			</View>

			<View>
				<Text className="text-sm font-medium mb-2">Type de charge</Text>
				<View className="flex-row flex-wrap gap-2">
					{LOAD_TYPES.map((option) => (
						<Chip
							key={option.value}
							label={option.label}
							isSelected={formState.loadType === option.value}
							onPress={() =>
								!isReadOnly &&
								setFormState((prev) => ({ ...prev, loadType: option.value }))
							}
						/>
					))}
				</View>
			</View>

			{formState.loadType !== "none" && (
				<View ref={scroll.field("increment")}>
					<Text className="text-sm font-medium mb-2">
						Incrément (kg){" "}
						<Text className="text-muted font-normal">
							le plus petit écart de charge à ta salle, 2,5 par défaut
						</Text>
					</Text>
					<Input
						ref={scroll.input("increment")}
						isInvalid={issueFor(issues, "increment") !== null}
						value={formState.increment}
						onChangeText={(increment) =>
							setFormState((prev) => ({ ...prev, increment }))
						}
						placeholder="2,5"
						keyboardType="decimal-pad"
						editable={!isReadOnly}
					/>
					<FormError message={issueFor(issues, "increment")} />
				</View>
			)}

			<View className="flex-row items-center justify-between">
				<Text className="text-sm font-medium">
					Unilatéral (un côté à la fois)
				</Text>
				<Host matchContents>
					<Switch
						value={formState.unilateral}
						onValueChange={(unilateral: boolean) =>
							!isReadOnly && setFormState((prev) => ({ ...prev, unilateral }))
						}
					/>
				</Host>
			</View>

			<View>
				<Text className="text-sm font-medium mb-2">Notes</Text>
				<TextArea
					value={formState.notes}
					onChangeText={(notes) => setFormState((prev) => ({ ...prev, notes }))}
					placeholder="Réglages, consignes d’exécution…"
					editable={!isReadOnly}
				/>
			</View>

			{!isReadOnly && !isCreating && (
				<Button
					variant="danger-soft"
					onPress={handleDelete}
					isDisabled={deleteMovement.isPending}
				>
					<Trash2 size={20} color={themeColors.destructive} strokeWidth={1.7} />
					<Button.Label>Supprimer l’exercice</Button.Label>
				</Button>
			)}
		</FormScreen>
	);
}
