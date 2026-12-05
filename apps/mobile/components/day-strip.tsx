import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { DayMark, dayMarkLabel } from "@/components/day-mark";
import { Text } from "@/components/ui/text";
import { addDays, dateOfDayKey } from "@/lib/journal/dates";
import type { DayStatus } from "@/lib/pathway/streaks";
import { useThemeColors } from "@/lib/theme";

// The last seven days, today on the right: sessions and journal of each day. Opens the day-by-day view.
export function DayStrip(props: { statuses: DayStatus[]; today: string }) {
	const router = useRouter();
	const colors = useThemeColors();
	const byDay = new Map(props.statuses.map((status) => [status.day, status]));
	const days = Array.from({ length: 7 }, (_, index) =>
		addDays(props.today, index - 6),
	);

	return (
		<Pressable
			onPress={() => router.push("/days")}
			accessibilityRole="button"
			accessibilityHint="Ouvre la vue jour par jour"
			className="gap-3 rounded-2xl bg-surface p-4 active:opacity-80"
		>
			<View className="flex-row items-center justify-between">
				<Text className="text-sm font-medium text-muted">7 derniers jours</Text>
				<View className="flex-row items-center gap-0.5">
					<Text className="text-sm text-accent">Jour par jour</Text>
					<ChevronRight size={16} color={colors.brand} />
				</View>
			</View>
			<View className="flex-row justify-between">
				{days.map((day) => {
					const date = dateOfDayKey(day);
					const status = byDay.get(day);
					return (
						<View
							key={day}
							className="items-center gap-1"
							accessible
							accessibilityLabel={`${format(date, "EEEE d MMMM", { locale: fr })} : ${dayMarkLabel(status)}`}
						>
							<Text className="text-xs capitalize text-muted">
								{format(date, "EEEEE", { locale: fr })}
							</Text>
							<DayMark
								label={String(date.getDate())}
								status={status}
								size={34}
								isToday={day === props.today}
							/>
						</View>
					);
				})}
			</View>
		</Pressable>
	);
}
