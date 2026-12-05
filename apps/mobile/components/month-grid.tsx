import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { Pressable, View } from "react-native";

import { DayMark, dayMarkLabel } from "@/components/day-mark";
import { Text } from "@/components/ui/text";
import { dateOfDayKey, daysBetween, mondayOf } from "@/lib/journal/dates";
import type { DayStatus } from "@/lib/pathway/streaks";

const WEEKDAY_LETTERS = ["L", "M", "M", "J", "V", "S", "D"];

// A month as a calendar, Monday first: each day with its sessions and journal, and the days a pathway
// changed stage outlined (see DayMark). Days after today are shown faded and cannot be picked; an
// empty day is never marked as missed.
export function MonthGrid(props: {
	/** First and last day of the month */
	from: string;
	to: string;
	today: string;
	selected: string;
	statuses: DayStatus[];
	/** Days a pathway changed stage, outlined */
	markedDays?: Set<string>;
	onSelect: (day: string) => void;
}) {
	const byDay = new Map(props.statuses.map((status) => [status.day, status]));
	const leading = daysBetween(mondayOf(props.from), props.from);
	const count = daysBetween(props.from, props.to) + 1;
	const cells: (string | null)[] = [
		...Array.from({ length: leading }, () => null),
		...Array.from({ length: count }, (_, index) => {
			const [year, month] = props.from.split("-");
			return `${year}-${month}-${String(index + 1).padStart(2, "0")}`;
		}),
	];
	while (cells.length % 7 !== 0) cells.push(null);
	const weeks = Array.from({ length: cells.length / 7 }, (_, index) =>
		cells.slice(index * 7, index * 7 + 7),
	);

	return (
		<View className="gap-1">
			<View className="flex-row">
				{WEEKDAY_LETTERS.map((letter, index) => (
					<Text key={index} className="flex-1 text-center text-xs text-muted">
						{letter}
					</Text>
				))}
			</View>
			{weeks.map((week, weekIndex) => (
				<View key={weekIndex} className="flex-row">
					{week.map((day, index) => {
						if (day === null) {
							return <View key={`empty-${index}`} className="flex-1" />;
						}
						const status = byDay.get(day);
						const future = day > props.today;
						const date = dateOfDayKey(day);
						return (
							<Pressable
								key={day}
								onPress={() => props.onSelect(day)}
								disabled={future}
								accessibilityRole="button"
								accessibilityState={{
									selected: day === props.selected,
									disabled: future,
								}}
								accessibilityLabel={`${format(date, "EEEE d MMMM", { locale: fr })}${future ? "" : ` : ${dayMarkLabel(status)}`}${props.markedDays?.has(day) ? ", changement d’étape" : ""}`}
								className="flex-1 items-center py-1"
							>
								<DayMark
									label={String(date.getDate())}
									status={future ? undefined : status}
									size={36}
									isToday={day === props.today}
									isSelected={day === props.selected}
									isFuture={future}
									isMarked={props.markedDays?.has(day)}
								/>
							</Pressable>
						);
					})}
				</View>
			))}
		</View>
	);
}
