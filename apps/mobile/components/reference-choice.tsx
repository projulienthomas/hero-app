import { View } from "react-native";

import { RadioRows } from "@/components/radio-rows";
import { Text } from "@/components/ui/text";
import { plural, shortDay } from "@/lib/pathway/explain";
import type { ReferenceShift } from "@/lib/pathway/start";

// The pathway's reference period does not follow its start by itself: whether to set it to days 2 to 8
// (for a period of a week), with the indicators asked during that same period. Its dates are kept
// unless the user picks the new ones.
export function ReferenceChoice(props: {
	shift: ReferenceShift;
	isShifted: boolean;
	onChange: (isShifted: boolean) => void;
}) {
	const shift = props.shift;
	const period = (from: string, to: string) =>
		`du ${shortDay(from)} au ${shortDay(to)}`;
	const taken = shift.indicators.length;
	return (
		<View className="gap-2">
			<View className="gap-0.5">
				<Text className="text-base font-medium">Période de référence</Text>
				<Text className="text-sm text-muted">
					{`Les jours auxquels la suite est comparée${taken > 0 ? `, avec ${plural(taken, "question posée", "questions posées")} seulement pendant ces jours` : ""}.`}
				</Text>
			</View>
			<RadioRows
				choices={[
					{
						value: "keep",
						label: `Garder ${period(shift.from, shift.to)}`,
					},
					{
						value: "shift",
						label: `Décaler ${period(shift.newFrom, shift.newTo)}, dès le lendemain du départ`,
					},
				]}
				value={props.isShifted ? "shift" : "keep"}
				onChange={(value) => props.onChange(value === "shift")}
			/>
		</View>
	);
}
