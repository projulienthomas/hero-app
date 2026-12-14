import { useState } from "react";
import { Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { useSetDayExecutionMode } from "@/lib/queries/programs";
import type { ExecutionMode } from "@/lib/queries/types";

const MODES: { value: ExecutionMode; label: string; help: string }[] = [
	{
		value: "guided",
		label: "Séance guidée",
		help: "Série après série, avec les cibles, l’échauffement et le repos.",
	},
	{
		value: "quick",
		label: "Routine express",
		help: "Une liste à cocher, sans poids du corps ni échauffement : chaque exercice est noté tel que prescrit, modifiable d’un geste.",
	},
];

// How a program day's session runs: the guided session or the « Routine express ». Saved at each change;
// `canChange` lets the screen refuse a change that would reload the day over unsaved edits.
export function DayModeCard(props: {
	day: { id: string; execution_mode: ExecutionMode };
	canChange: () => boolean;
}) {
	const setMode = useSetDayExecutionMode();
	// Shown at once while it is saved; the screen mounts this card again once the day reloads
	const [shown, setShown] = useState(props.day.execution_mode);

	const change = (mode: ExecutionMode) => {
		if (mode === shown || !props.canChange()) return;
		setShown(mode);
		setMode.mutate(
			{ id: props.day.id, mode },
			{
				onError: (error) => {
					setShown(props.day.execution_mode);
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer le mode."),
					);
				},
			},
		);
	};

	return (
		<View className="mb-4 gap-3 rounded-xl border border-border bg-surface p-4">
			<Text className="text-base font-semibold">Déroulé</Text>
			<View className="flex-row flex-wrap gap-2">
				{MODES.map((option) => (
					<Chip
						key={option.value}
						label={option.label}
						isSelected={shown === option.value}
						onPress={() => change(option.value)}
					/>
				))}
			</View>
			<Text className="text-sm text-muted">
				{MODES.find((option) => option.value === shown)?.help}
			</Text>
		</View>
	);
}
