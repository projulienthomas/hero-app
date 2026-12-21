import { useState } from "react";
import { View } from "react-native";

import { FeelPicker, type FeelValue } from "@/components/feel-picker";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { feelToSave } from "@/lib/session/feel";
import type { Tolerance } from "@/lib/session/tolerance";

// « Noter mon ressenti »: the effort and the feel of an exercise, or of a whole routine. Always
// optional, and only opened by the user.
export function FeelSheet(props: {
	isOpen: boolean;
	title: string;
	initial: FeelValue;
	showEffort: boolean;
	tolerance: Tolerance | null;
	onSave: (value: FeelValue) => void;
	onClose: () => void;
}) {
	return (
		<Sheet isOpen={props.isOpen} onClose={props.onClose} title={props.title}>
			{props.isOpen && (
				<Fields
					initial={props.initial}
					showEffort={props.showEffort}
					tolerance={props.tolerance}
					onSave={(value) => {
						props.onSave(value);
						props.onClose();
					}}
				/>
			)}
		</Sheet>
	);
}

function Fields(props: {
	initial: FeelValue;
	showEffort: boolean;
	tolerance: Tolerance | null;
	onSave: (value: FeelValue) => void;
}) {
	const [value, setValue] = useState(props.initial);
	return (
		<View className="gap-4">
			<FeelPicker
				value={value}
				onChange={setValue}
				showEffort={props.showEffort}
				tolerance={props.tolerance}
			/>
			<Button
				onPress={() =>
					props.onSave({
						effort: value.effort,
						// An empty feel clears the one noted before; null would keep it
						feel: feelToSave(value.feel) ?? (props.initial.feel ? {} : null),
					})
				}
			>
				<Button.Label>Enregistrer le ressenti</Button.Label>
			</Button>
		</View>
	);
}
