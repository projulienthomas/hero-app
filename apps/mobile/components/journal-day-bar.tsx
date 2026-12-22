import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import * as Haptics from "expo-haptics";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { SCREEN_CONTENT } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { addDays, dateOfDayKey } from "@/lib/journal/dates";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// "Aujourd’hui, 21 décembre", "Hier, 20 décembre", "Samedi 19 décembre"
export function journalDayTitle(day: string, today: string) {
	const date = format(dateOfDayKey(day), "d MMMM", { locale: fr });
	if (day === today) return `Aujourd’hui, ${date}`;
	if (day === addDays(today, -1)) return `Hier, ${date}`;
	const weekday = format(dateOfDayKey(day), "EEEE", { locale: fr });
	return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${date}`;
}

// The day of the journal shown, with the days around it: never past today
export function JournalDayBar(props: {
	day: string;
	today: string;
	onChange: (day: string) => void;
}) {
	const colors = useThemeColors();
	const isLast = props.day >= props.today;
	const goTo = (day: string) => {
		Haptics.selectionAsync();
		props.onChange(day);
	};
	return (
		<View className="px-2">
			<View
				className={cn("flex-row items-center justify-between", SCREEN_CONTENT)}
			>
				<Pressable
					onPress={() => goTo(addDays(props.day, -1))}
					accessibilityRole="button"
					accessibilityLabel="Jour précédent"
					className="h-11 w-11 items-center justify-center active:opacity-70"
				>
					<ChevronLeft size={22} color={colors.foreground} />
				</Pressable>
				<Text
					className="flex-1 text-center text-base font-medium"
					accessibilityRole="header"
					// Always on screen, above what scrolls
					maxFontSizeMultiplier={1.6}
				>
					{journalDayTitle(props.day, props.today)}
				</Text>
				<Pressable
					onPress={() => goTo(addDays(props.day, 1))}
					disabled={isLast}
					accessibilityRole="button"
					accessibilityLabel="Jour suivant"
					accessibilityState={{ disabled: isLast }}
					className="h-11 w-11 items-center justify-center active:opacity-70"
				>
					{/* Nothing after today: no arrow, its room kept so the day stays centred */}
					{!isLast && <ChevronRight size={22} color={colors.foreground} />}
				</Pressable>
			</View>
		</View>
	);
}
