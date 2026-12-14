import { Button, Input } from "heroui-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { FormError } from "@/components/form-error";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import { BANDS } from "@/lib/equipment/places";
import {
	doseForm,
	hasOwnDose,
	readDoseForm,
	variantPrescriptions,
	type DoseForm,
} from "@/lib/equipment/variant";
import { prescriptionTemplate } from "@/lib/equipment/template";
import { errorMessage } from "@/lib/errors";
import { doseText } from "@/lib/program/dose-text";
import { useSaveVariantDose } from "@/lib/queries/places";
import type { Slot, SlotAlternative } from "@/lib/queries/types";

function DoseField(props: {
	label: string;
	value: string;
	placeholder: string;
	onChange: (value: string) => void;
	decimal?: boolean;
}) {
	return (
		<View className="flex-1">
			<Text className="mb-1 text-sm text-muted">{props.label}</Text>
			<Input
				variant="secondary"
				value={props.value}
				onChangeText={props.onChange}
				keyboardType={props.decimal ? "decimal-pad" : "number-pad"}
				placeholder={props.placeholder}
				maxLength={6}
				accessibilityLabel={props.label}
			/>
		</View>
	);
}

// The variants of a slot (its alternatives) with their dose: one tap opens the sheet that sets the
// variant's own label, sets, range, hold and load (ADR-0013). An empty field takes the slot's value.
// Written at once, apart from the slot's form.
export function VariantDoses(props: { slot: Slot }) {
	const saveDose = useSaveVariantDose();
	const [editing, setEditing] = useState<SlotAlternative | null>(null);
	const [form, setForm] = useState<DoseForm | null>(null);
	const [problem, setProblem] = useState<string | null>(null);

	const open = (alternative: SlotAlternative) => {
		setEditing(alternative);
		setForm(doseForm(alternative));
		setProblem(null);
	};

	const lineOf = (alternative: SlotAlternative) =>
		hasOwnDose(alternative)
			? doseText(
					variantPrescriptions(
						props.slot.set_prescriptions,
						alternative,
						prescriptionTemplate(props.slot, alternative.movement),
					),
					alternative.movement.measure,
				)
			: "Même dose que l’exercice prévu";

	const save = () => {
		if (!editing || !form) return;
		const read = readDoseForm(form);
		if (read.problem !== null) {
			setProblem(read.problem);
			return;
		}
		saveDose.mutate(
			{
				slotId: props.slot.id,
				movementId: editing.movement.id,
				dose: read.dose,
			},
			{
				onSuccess: () => setEditing(null),
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer la dose."),
					),
			},
		);
	};

	if (props.slot.alternatives.length === 0) return null;
	const measure = editing?.movement.measure ?? "reps";
	const isBand = editing?.movement.equipment === BANDS;

	return (
		<View className="gap-2">
			<Text className="text-lg font-semibold">Variantes</Text>
			<Text className="text-sm text-muted">
				Une alternative peut avoir sa propre dose : elle s’applique quand elle
				remplace l’exercice, choisie par le lieu ou par toi.
			</Text>
			{props.slot.alternatives.map((alternative) => (
				<Pressable
					key={alternative.movement.id}
					onPress={() => open(alternative)}
					accessibilityRole="button"
					accessibilityHint="Modifier la dose de cette variante"
					className="gap-0.5 rounded-xl border border-border p-3 active:opacity-70"
				>
					<Text className="font-medium">
						{alternative.movement.name}
						{alternative.label ? ` · ${alternative.label}` : ""}
					</Text>
					<Text className="text-sm text-muted">{lineOf(alternative)}</Text>
				</Pressable>
			))}

			<Sheet
				isOpen={editing !== null}
				onClose={() => setEditing(null)}
				title={editing?.movement.name}
			>
				{editing && form && (
					<View className="gap-3">
						<View>
							<Text className="mb-1 text-sm text-muted">Libellé</Text>
							<Input
								variant="secondary"
								value={form.label}
								onChangeText={(label) => setForm({ ...form, label })}
								placeholder="Facultatif"
								maxLength={60}
								accessibilityLabel="Libellé de la variante"
							/>
						</View>
						<View className="flex-row gap-3">
							<DoseField
								label="Séries"
								placeholder="—"
								value={form.setCount}
								onChange={(setCount) => setForm({ ...form, setCount })}
							/>
							<DoseField
								label={measure === "duration" ? "Durée min (s)" : "Reps min"}
								placeholder="—"
								value={form.repMin}
								onChange={(repMin) => setForm({ ...form, repMin })}
							/>
							<DoseField
								label={measure === "duration" ? "Durée max (s)" : "Reps max"}
								placeholder="—"
								value={form.repMax}
								onChange={(repMax) => setForm({ ...form, repMax })}
							/>
						</View>
						<View className="flex-row gap-3">
							<DoseField
								label="Tenue (s)"
								placeholder="—"
								value={form.hold}
								onChange={(hold) => setForm({ ...form, hold })}
							/>
							<DoseField
								label={isBand ? "Niveau d’élastique" : "Charge (kg)"}
								placeholder="—"
								decimal={!isBand}
								value={form.load}
								onChange={(load) => setForm({ ...form, load })}
							/>
						</View>
						<Text className="text-xs text-muted">
							Un champ vide reprend la dose de l’exercice prévu. La charge sert
							de départ quand la variante n’a jamais été faite.
						</Text>
						<FormError message={problem ?? undefined} />
						<Button isDisabled={saveDose.isPending} onPress={save}>
							{saveDose.isPending && <ActivityIndicator size="small" />}
							<Button.Label>Enregistrer</Button.Label>
						</Button>
					</View>
				)}
			</Sheet>
		</View>
	);
}
