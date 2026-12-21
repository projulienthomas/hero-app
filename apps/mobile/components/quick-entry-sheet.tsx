import { Input } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";

import { FormError } from "@/components/form-error";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { LOAD_MAX_LENGTH, COUNT_MAX_LENGTH } from "@/lib/logged-sets";
import { hasNoLoad, type Movement } from "@/lib/queries/types";
import {
	entryForm,
	readEntryForm,
	type EntryForm,
	type QuickEntry,
} from "@/lib/session/quick-routine";

function Field(props: {
	label: string;
	accessibilityLabel: string;
	value: string;
	onChange: (value: string) => void;
	maxLength: number;
	isDecimal?: boolean;
}) {
	return (
		<View className="min-w-28 flex-1">
			<Text className="mb-1 text-sm text-muted">{props.label}</Text>
			<Input
				variant="secondary"
				value={props.value}
				onChangeText={props.onChange}
				keyboardType={props.isDecimal ? "decimal-pad" : "number-pad"}
				maxLength={props.maxLength}
				placeholder="—"
				accessibilityLabel={props.accessibilityLabel}
			/>
		</View>
	);
}

// « Routine express »: what was done when it is not the prescription. Saving it does the exercise.
export function QuickEntrySheet(props: {
	/** null: closed */
	exercise: { movement: Movement; entry: QuickEntry } | null;
	onSave: (entry: QuickEntry) => void;
	onClose: () => void;
}) {
	return (
		<Sheet
			isOpen={props.exercise !== null}
			onClose={props.onClose}
			title={props.exercise?.movement.name}
		>
			{props.exercise && (
				<EntryFields {...props.exercise} onSave={props.onSave} />
			)}
		</Sheet>
	);
}

function EntryFields(props: {
	movement: Movement;
	entry: QuickEntry;
	onSave: (entry: QuickEntry) => void;
}) {
	const [form, setForm] = useState<EntryForm>(() => entryForm(props.entry));
	const [problem, setProblem] = useState<string | null>(null);
	const isTimed = props.movement.measure === "duration";
	const noLoad = hasNoLoad(props.movement);
	const set = (key: keyof EntryForm) => (value: string) =>
		setForm((current) => ({ ...current, [key]: value }));

	const save = () => {
		const read = readEntryForm(form, props.entry, {
			measure: props.movement.measure,
			noLoad,
		});
		if (read.entry) props.onSave(read.entry);
		else setProblem(read.problem);
	};

	return (
		<View className="gap-3">
			<View className="flex-row flex-wrap gap-3">
				<Field
					label="Séries"
					accessibilityLabel="Nombre de séries"
					value={form.setCount}
					onChange={set("setCount")}
					maxLength={2}
				/>
				<Field
					label={isTimed ? "Durée (s)" : "Reps"}
					accessibilityLabel={
						isTimed ? "Durée en secondes" : "Répétitions par série"
					}
					value={form.value}
					onChange={set("value")}
					maxLength={COUNT_MAX_LENGTH}
				/>
				{!isTimed && (
					<Field
						label="Tenue (s)"
						accessibilityLabel="Tenue de chaque rep en secondes"
						value={form.hold}
						onChange={set("hold")}
						maxLength={4}
					/>
				)}
				<Field
					label="Distance (m)"
					accessibilityLabel="Distance en mètres"
					value={form.distance}
					onChange={set("distance")}
					maxLength={7}
					isDecimal
				/>
				{!noLoad && (
					<Field
						label="Charge (kg)"
						accessibilityLabel="Charge en kilos"
						value={form.weight}
						onChange={set("weight")}
						maxLength={LOAD_MAX_LENGTH}
						isDecimal
					/>
				)}
			</View>
			<FormError message={problem ?? undefined} />
			<Button onPress={save}>
				<Button.Label>C’est fait</Button.Label>
			</Button>
		</View>
	);
}
