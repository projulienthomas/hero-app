import { View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import { prescriptionLabels, type Slot } from "@/lib/queries/types";

// What the session's program day holds: its movements in order with their sets. A bottom sheet opened
// from the session's title; nothing to edit.
export function SessionDaySheet(props: {
	isOpen: boolean;
	title: string;
	/** null: a free session, outside the program */
	slots: Slot[] | null;
	onClose: () => void;
}) {
	const slots = props.slots ?? [];

	return (
		<Sheet isOpen={props.isOpen} onClose={props.onClose} title={props.title}>
			<View className="gap-4">
				{slots.length === 0 && (
					<Text className="text-muted">
						Pas de programme pour cette séance.
					</Text>
				)}
				{slots.map((slot, index) => (
					<View key={slot.id} className="flex-row items-center gap-3">
						{/* A minimum size, not a fixed one: a larger text size would cut the number */}
						<View className="min-h-6 min-w-6 items-center justify-center rounded-full bg-default px-1">
							<Text className="text-xs font-bold">{index + 1}</Text>
						</View>
						<View className="flex-1">
							<Text>{slot.movement.name}</Text>
							<Text className="text-xs text-muted">
								{prescriptionLabels(slot).join(" / ")}
							</Text>
						</View>
					</View>
				))}
			</View>
		</Sheet>
	);
}
