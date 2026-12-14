import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input } from "heroui-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Text } from "@/components/ui/text";
import {
	BANDS,
	DUMBBELL,
	EQUIPMENT_KEYS,
	placeProblems,
} from "@/lib/equipment/places";
import { errorMessage } from "@/lib/errors";
import { isSameForm, parseOptional } from "@/lib/form";
import { equipmentLabel } from "@/lib/movement-library";
import { useDeletePlace, usePlaces, useSavePlace } from "@/lib/queries/places";
import type { PlaceRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

type Draft = {
	name: string;
	equipment: string[];
	bandLevels: string;
	dumbbellMinKg: string;
	dumbbellStepKg: string;
};

const numberText = (value: number | null) =>
	value === null ? "" : String(value).replace(".", ",");

function NumberField(props: {
	label: string;
	hint: string;
	value: string;
	problem: string | null;
	onChange: (value: string) => void;
	decimal?: boolean;
}) {
	return (
		<View className="gap-1">
			<Text className="font-medium">{props.label}</Text>
			<Input
				isInvalid={props.problem !== null}
				value={props.value}
				onChangeText={props.onChange}
				keyboardType={props.decimal ? "decimal-pad" : "number-pad"}
				placeholder={props.hint}
				maxLength={6}
			/>
			<FormError message={props.problem} />
		</View>
	);
}

function PlaceForm(props: { place: PlaceRow | null; places: PlaceRow[] }) {
	const router = useRouter();
	const colors = useThemeColors();
	const savePlace = useSavePlace();
	const deletePlace = useDeletePlace();
	const existing = props.place;
	const [initial] = useState<Draft>(() => ({
		name: existing?.name ?? "",
		equipment: existing?.equipment ?? [],
		bandLevels: numberText(existing?.band_levels ?? null),
		dumbbellMinKg: numberText(existing?.dumbbell_min_kg ?? null),
		dumbbellStepKg: numberText(existing?.dumbbell_step_kg ?? null),
	}));
	const [draft, setDraft] = useState(initial);
	const [submitted, setSubmitted] = useState(false);
	const scroll = useFormScroll();

	const isDirty = !isSameForm(draft, initial);
	const guard = useUnsavedChangesGuard(isDirty);
	const hasBands = draft.equipment.includes(BANDS);
	const hasDumbbells = draft.equipment.includes(DUMBBELL);
	const values = {
		name: draft.name,
		equipment: draft.equipment,
		bandLevels: hasBands ? parseOptional(draft.bandLevels) : null,
		dumbbellMinKg: hasDumbbells ? parseOptional(draft.dumbbellMinKg) : null,
		dumbbellStepKg: hasDumbbells ? parseOptional(draft.dumbbellStepKg) : null,
	};
	const problems = placeProblems(
		values,
		props.places
			.filter((place) => place.id !== existing?.id)
			.map((place) => place.name),
	);
	const shown = submitted ? problems : {};

	const toggle = (key: string) =>
		setDraft({
			...draft,
			equipment: draft.equipment.includes(key)
				? draft.equipment.filter((item) => item !== key)
				: [...draft.equipment, key],
		});

	const save = () => {
		if (savePlace.isPending) return;
		if (Object.keys(problems).length > 0) {
			setSubmitted(true);
			scroll.reveal(problems.name ? "name" : "loads");
			return;
		}
		savePlace.mutate(
			{
				id: existing?.id ?? null,
				position: props.places.length,
				place: {
					name: values.name.trim(),
					// In the library's order, whatever the order ticked
					equipment: EQUIPMENT_KEYS.filter((key) =>
						draft.equipment.includes(key),
					),
					band_levels: values.bandLevels,
					dumbbell_min_kg: values.dumbbellMinKg,
					dumbbell_step_kg: values.dumbbellStepKg,
				},
			},
			{
				onSuccess: () => guard.leave(() => router.back()),
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer le lieu."),
					),
			},
		);
	};

	const confirmDelete = () => {
		if (!existing) return;
		Alert.alert(
			`Supprimer « ${existing.name} » ?`,
			"Tes séances faites ici gardent leurs exercices ; elles n’ont simplement plus de lieu.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deletePlace.mutate(existing.id, {
							onSuccess: () => guard.leave(() => router.back()),
							onError: (error) =>
								Alert.alert(
									"Erreur",
									errorMessage(error, "Impossible de supprimer le lieu."),
								),
						}),
				},
			],
		);
	};

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				title={existing ? existing.name : "Nouveau lieu"}
				canSave={!existing || isDirty}
				isSaving={savePlace.isPending}
				onSave={save}
				onCancel={() => router.back()}
			/>
			<View ref={scroll.field("name")} className="gap-2">
				<Text className="text-lg font-semibold">Nom</Text>
				<Input
					ref={scroll.input("name")}
					isInvalid={Boolean(shown.name)}
					value={draft.name}
					onChangeText={(name) => setDraft({ ...draft, name })}
					placeholder="Maison, Salle, Bureau…"
					maxLength={40}
					autoFocus={!existing}
					returnKeyType="done"
				/>
				<FormError message={shown.name ?? null} />
			</View>
			<View className="gap-2">
				<Text className="text-lg font-semibold">Matériel</Text>
				<Text className="text-sm text-muted">
					Les exercices au poids du corps se font partout.
				</Text>
				<View className="flex-row flex-wrap gap-2">
					{EQUIPMENT_KEYS.map((key) => (
						<Chip
							key={key}
							label={equipmentLabel(key)}
							isSelected={draft.equipment.includes(key)}
							onPress={() => toggle(key)}
						/>
					))}
				</View>
			</View>
			{(hasBands || hasDumbbells) && (
				<View ref={scroll.field("loads")} className="gap-3">
					{hasDumbbells && (
						<>
							<NumberField
								label="Plus petit haltère (kg)"
								hint="Ex. 2"
								decimal
								value={draft.dumbbellMinKg}
								problem={shown.dumbbellMinKg ?? null}
								onChange={(dumbbellMinKg) =>
									setDraft({ ...draft, dumbbellMinKg })
								}
							/>
							<NumberField
								label="Pas entre deux haltères (kg)"
								hint="Ex. 2"
								decimal
								value={draft.dumbbellStepKg}
								problem={shown.dumbbellStepKg ?? null}
								onChange={(dumbbellStepKg) =>
									setDraft({ ...draft, dumbbellStepKg })
								}
							/>
							<Text className="text-sm text-muted">
								Les charges proposées sur haltères sont arrondies au plus proche
								de ceux que tu as ici.
							</Text>
						</>
					)}
					{hasBands && (
						<>
							<NumberField
								label="Niveaux d’élastiques"
								hint="Ex. 5"
								value={draft.bandLevels}
								problem={shown.bandLevels ?? null}
								onChange={(bandLevels) => setDraft({ ...draft, bandLevels })}
							/>
							<Text className="text-sm text-muted">
								Sur élastique, la charge se note en niveau (1 le plus léger) et
								progresse d’un niveau à la fois.
							</Text>
						</>
					)}
				</View>
			)}
			{existing && (
				<Button
					variant="danger-soft"
					isDisabled={deletePlace.isPending}
					onPress={confirmDelete}
				>
					{deletePlace.isPending && (
						<ActivityIndicator size="small" color={colors.destructive} />
					)}
					<Button.Label>Supprimer le lieu</Button.Label>
				</Button>
			)}
		</FormScreen>
	);
}

// Creates a place (`/place-edit/new`) or edits one: its name, its equipment, its dumbbells and bands
export default function PlaceEditScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const places = usePlaces();

	if (places.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator color={colors.mutedForeground} />
			</View>
		);
	}
	const existing =
		(places.data ?? []).find((place) => place.id === params.id) ?? null;
	if (!places.data || (params.id !== "new" && !existing)) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					{places.error
						? errorMessage(places.error, "Impossible de charger le lieu.")
						: "Ce lieu n’existe plus."}
				</Text>
			</View>
		);
	}
	return <PlaceForm place={existing} places={places.data} />;
}
