import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { View } from "react-native";

import { dayMarkLabel } from "@/components/day-mark";
import { Text } from "@/components/ui/text";
import { dateOfDayKey } from "@/lib/journal/dates";
import { weekDays } from "@/lib/pathway/home";
import type { DayStatus } from "@/lib/pathway/streaks";
import { cn } from "@/lib/utils";

// The week of today, Monday to Sunday, as seven dots: filled on an active day, outlined today, faint
// for the days to come. An empty day is only empty: never marked as missed. The day-by-day view keeps
// the detail of each day (components/day-mark.tsx).
export function DayStrip(props: { statuses: DayStatus[]; today: string }) {
	const byDay = new Map(props.statuses.map((status) => [status.day, status]));

	return (
		<View className="flex-row justify-between">
			{weekDays(props.today).map((day) => {
				const date = dateOfDayKey(day);
				const status = byDay.get(day);
				const future = day > props.today;
				const isToday = day === props.today;
				const active = status?.active === true;
				return (
					<View
						key={day}
						className={cn("items-center gap-1.5", future && "opacity-40")}
						accessible
						accessibilityLabel={`${format(date, "EEEE d MMMM", { locale: fr })}${isToday ? ", aujourd’hui" : ""} : ${
							future
								? "à venir"
								: active
									? `jour actif, ${dayMarkLabel(status)}`
									: "rien de noté"
						}`}
					>
						<Text
							className={cn(
								"text-xs capitalize",
								isToday ? "font-semibold text-accent" : "text-muted",
							)}
						>
							{format(date, "EEEEE", { locale: fr })}
						</Text>
						<View
							className={cn(
								"h-4 w-4 rounded-full",
								active
									? "bg-accent"
									: isToday
										? "border-2 border-accent"
										: "bg-default",
							)}
						/>
					</View>
				);
			})}
		</View>
	);
}
