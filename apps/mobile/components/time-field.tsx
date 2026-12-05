import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { Clock } from "lucide-react-native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { ReminderTime } from "@/lib/reminders/plan";
import { timeText } from "@/lib/reminders/plan";
import { useThemeColors } from "@/lib/theme";

// A time of day picked with the native picker: the compact picker on iOS, a field opening the dialog
// on Android
export function TimeField(props: {
	label: string;
	value: ReminderTime;
	disabled?: boolean;
	onChange: (time: ReminderTime) => void;
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const value = new Date(2000, 0, 1, props.value.hour, props.value.minute);
	const pick = (date: Date) =>
		props.onChange({ hour: date.getHours(), minute: date.getMinutes() });

	return (
		<View
			className={cn(
				"flex-row items-center justify-between gap-3 rounded-xl bg-default px-3 py-1.5",
				props.disabled && "opacity-50",
			)}
		>
			<Text className="text-base">{props.label}</Text>
			{Platform.OS === "ios" ? (
				<DateTimePicker
					value={value}
					mode="time"
					display="compact"
					locale="fr_FR"
					accentColor={colors.brand}
					disabled={props.disabled}
					onValueChange={(_event, date) => pick(date)}
					// The native compact picker has no intrinsic size here: without one it overflows the row
					style={{ width: 88, height: 36 }}
				/>
			) : (
				<Pressable
					onPress={() => setIsOpen(true)}
					disabled={props.disabled}
					accessibilityRole="button"
					accessibilityLabel={`${props.label} : ${timeText(props.value)}`}
					className="flex-row items-center gap-2 py-2"
				>
					<Text className="text-base font-medium">{timeText(props.value)}</Text>
					<Clock size={18} color={colors.mutedForeground} />
				</Pressable>
			)}
			{Platform.OS === "android" && isOpen && (
				<DateTimePicker
					value={value}
					mode="time"
					is24Hour
					onValueChange={(_event, date) => {
						setIsOpen(false);
						pick(date);
					}}
					onDismiss={() => setIsOpen(false)}
				/>
			)}
		</View>
	);
}
