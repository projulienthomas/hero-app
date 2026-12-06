import { Button } from "heroui-native";
import { ChevronsRight } from "lucide-react-native";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import type { Movement } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

export type NextExercise = {
	slotId: string;
	movement: Movement;
	alternatives: Movement[];
};

// The next movement of the program day not done yet in the session, its alternatives, and a way to
// skip it for now
export function SessionNextExercise(props: {
	next: NextExercise;
	onStart: (movementId: string) => void;
	onSkip: () => void;
}) {
	const colors = useThemeColors();
	const next = props.next;

	return (
		<View className="mt-6">
			<Text className="mb-3 text-lg font-semibold">Exercice suivant</Text>

			<View className="mb-3 flex-row gap-2">
				<Button
					onPress={() => props.onStart(next.movement.id)}
					variant="outline"
					className="flex-1 border-2 border-dotted border-border bg-default/20"
				>
					<Button.Label>{next.movement.name}</Button.Label>
				</Button>

				<Button
					onPress={props.onSkip}
					variant="outline"
					className="w-24 border-none bg-default/60"
				>
					<Button.Label>Passer</Button.Label>
					<ChevronsRight size={16} color={colors.mutedForeground} />
				</Button>
			</View>

			{next.alternatives.length > 0 && (
				<View className="mb-3">
					<Text className="mb-2 text-sm font-medium text-muted">
						Alternatives
					</Text>
					{next.alternatives.map((alternative) => (
						<Button
							key={alternative.id}
							onPress={() => props.onStart(alternative.id)}
							variant="outline"
							className="mb-2 border-2 border-dotted border-border bg-default/20"
						>
							<Button.Label>{alternative.name}</Button.Label>
						</Button>
					))}
				</View>
			)}
		</View>
	);
}
