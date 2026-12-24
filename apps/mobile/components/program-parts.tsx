import { MenuView, type MenuAction } from "@expo/ui/community/menu";
import { Input } from "heroui-native";
import { ChevronsUpDown, MoreHorizontal } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { hasCues } from "@/lib/program/cues";
import type { Movement } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The pieces of the program screen (app/(protected)/program.tsx)

export type MovementRef = Pick<Movement, "id" | "name">;

/** An exercise of the session being edited: a draft until it is saved */
export type ExerciseProgram = {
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
};

/** What is picked now, over the menu that changes it */
export function PickerRow(props: {
	label: string;
	value: string;
	actions: MenuAction[];
	onAction: (id: string) => void;
	isFirst?: boolean;
}) {
	const colors = useThemeColors();
	return (
		<View className={cn(!props.isFirst && "border-t border-border")}>
			<MenuView
				actions={props.actions}
				onPressAction={(event) => props.onAction(event.nativeEvent.event)}
			>
				<View
					accessible
					accessibilityRole="button"
					accessibilityLabel={`${props.label} : ${props.value}`}
					accessibilityHint="En choisir un autre, en ajouter ou modifier celui-ci"
					className="min-h-14 flex-row items-center gap-3 py-3"
				>
					<View className="flex-1 gap-0.5">
						<Text className="text-sm text-muted">{props.label}</Text>
						<Text className="text-base font-semibold">{props.value}</Text>
					</View>
					<ChevronsUpDown size={18} color={colors.mutedForeground} />
				</View>
			</MenuView>
		</View>
	);
}

/** The name of a program or a session, created or renamed */
export function NameField(props: {
	value: string;
	placeholder: string;
	submitLabel: string;
	onChange: (value: string) => void;
	onSubmit: () => void;
	onCancel: () => void;
}) {
	return (
		<View className="gap-2">
			<Input
				value={props.value}
				onChangeText={props.onChange}
				placeholder={props.placeholder}
				accessibilityLabel={props.placeholder}
				autoFocus
				selectTextOnFocus
				clearButtonMode="while-editing"
				returnKeyType="done"
				onSubmitEditing={props.onSubmit}
			/>
			<View className="flex-row justify-end gap-2">
				<Button size="sm" variant="ghost" onPress={props.onCancel}>
					<Button.Label>Annuler</Button.Label>
				</Button>
				<Button size="sm" onPress={props.onSubmit}>
					<Button.Label>{props.submitLabel}</Button.Label>
				</Button>
			</View>
		</View>
	);
}

export type ExerciseAction =
	| { kind: "alternative" | "cues" | "up" | "down" | "remove" }
	| {
			kind: "alternative-up" | "alternative-down" | "alternative-remove";
			index: number;
	  };

/** An exercise: a tap opens its settings, « … » holds the rest (order, alternatives, removal) */
export function ProgramExerciseRow(props: {
	exercise: ExerciseProgram;
	index: number;
	count: number;
	onOpen: (slotId: string) => void;
	onAction: (action: ExerciseAction) => void;
}) {
	const colors = useThemeColors();
	const { exercise, index } = props;
	const slotId = exercise.slotId;
	const alternatives = exercise.alternatives;

	const actions: MenuAction[] = [
		...(hasCues(exercise.cues, exercise.note ?? null)
			? [
					{
						id: "cues",
						title: "Voir les consignes",
						image: "info.circle" as const,
					},
				]
			: []),
		...(index > 0
			? [{ id: "up", title: "Monter", image: "arrow.up" as const }]
			: []),
		...(index < props.count - 1
			? [{ id: "down", title: "Descendre", image: "arrow.down" as const }]
			: []),
		{ id: "alternative", title: "Ajouter une alternative", image: "plus" },
		// Each alternative: its place in the list, or out
		...alternatives.map((alternative, i) => ({
			id: `alternative:${i}`,
			title: `Alternative : ${alternative.name}`,
			subactions: [
				...(i > 0 ? [{ id: `alternative-up:${i}`, title: "Monter" }] : []),
				...(i < alternatives.length - 1
					? [{ id: `alternative-down:${i}`, title: "Descendre" }]
					: []),
				{
					id: `alternative-remove:${i}`,
					title: "Retirer",
					attributes: { destructive: true },
				},
			],
		})),
		{
			id: "remove",
			title: "Retirer l’exercice",
			image: "trash",
			attributes: { destructive: true },
		},
	];

	const onAction = (id: string) => {
		const [kind, at] = id.split(":");
		props.onAction(
			(at === undefined
				? { kind }
				: { kind, index: Number(at) }) as ExerciseAction,
		);
	};

	return (
		<View
			className={cn(
				"flex-row items-center gap-1",
				index > 0 && "border-t border-border",
			)}
		>
			<Pressable
				onPress={() => slotId && props.onOpen(slotId)}
				disabled={!slotId}
				accessibilityRole="button"
				accessibilityHint={
					slotId ? "Règle les séries, le repos et la charge" : undefined
				}
				className="min-h-14 flex-1 justify-center gap-0.5 py-3 active:opacity-70"
			>
				<Text className="text-base font-medium">{exercise.movement.name}</Text>
				<Text className="text-sm text-muted">
					{exercise.summary ??
						"Séries par défaut, à régler une fois la séance enregistrée"}
				</Text>
				{alternatives.length > 0 && (
					<Text className="text-sm text-muted">
						ou {alternatives.map((alternative) => alternative.name).join(", ")}
					</Text>
				)}
			</Pressable>
			<MenuView
				title={exercise.movement.name}
				actions={actions}
				onPressAction={(event) => onAction(event.nativeEvent.event)}
			>
				<View
					accessible
					accessibilityRole="button"
					accessibilityLabel={`Autres actions pour ${exercise.movement.name}`}
					className="h-11 w-11 items-center justify-center"
				>
					<MoreHorizontal size={20} color={colors.mutedForeground} />
				</View>
			</MenuView>
		</View>
	);
}
