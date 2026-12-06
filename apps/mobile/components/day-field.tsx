import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { CalendarDays } from "lucide-react-native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import { useThemeColors } from "@/lib/theme";

// A calendar day picked with the native date picker, kept as a day key ('yyyy-MM-dd'): the compact
// picker on iOS, a field opening the dialog on Android. Days outside [min, max] cannot be picked.
export function DayField(props: {
	label: string;
	value: string;
	min?: string | null;
	max?: string | null;
	onChange: (day: string) => void;
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const value = dateOfDayKey(props.value);
	const pick = (date: Date) => {
		let day = dayKeyOf(date);
		if (props.min && day < props.min) day = props.min;
		if (props.max && day > props.max) day = props.max;
		props.onChange(day);
	};

	return (
		<View className="flex-row items-center justify-between gap-3 rounded-xl bg-default px-3 py-1.5">
			<Text className="text-base">{props.label}</Text>
			{Platform.OS === "ios" ? (
				<DateTimePicker
					value={value}
					mode="date"
					display="compact"
					locale="fr_FR"
					// The native compact picker has no intrinsic size here: without one it overflows the row
					style={{ width: 136, height: 36 }}
					accentColor={colors.brand}
					minimumDate={props.min ? dateOfDayKey(props.min) : undefined}
					maximumDate={props.max ? dateOfDayKey(props.max) : undefined}
					onValueChange={(_event, date) => pick(date)}
				/>
			) : (
				<Pressable
					onPress={() => setIsOpen(true)}
					accessibilityRole="button"
					accessibilityLabel={`${props.label} : ${format(value, "d MMMM yyyy", { locale: fr })}`}
					className="flex-row items-center gap-2 py-2"
				>
					<Text className="text-base font-medium">
						{format(value, "d MMM yyyy", { locale: fr })}
					</Text>
					<CalendarDays size={18} color={colors.mutedForeground} />
				</Pressable>
			)}
			{Platform.OS === "android" && isOpen && (
				<DateTimePicker
					value={value}
					mode="date"
					minimumDate={props.min ? dateOfDayKey(props.min) : undefined}
					maximumDate={props.max ? dateOfDayKey(props.max) : undefined}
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
