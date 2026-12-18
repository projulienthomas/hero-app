import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import { dateOfDayKey } from "@/lib/journal/dates";
import { cn } from "@/lib/utils";

const BAR_HEIGHT = 56;

// Active days of each of the last weeks, as bars out of 7. The current week is drawn lighter: it is
// not over. A week without anything keeps a thin base line, never a warning.
export function WeeklyBars(props: {
	weeks: { week: string; active: number; days: number }[];
}) {
	const last = props.weeks[props.weeks.length - 1];
	return (
		<View className="gap-3 rounded-card bg-surface p-4">
			<View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
				<Text className="text-sm font-medium text-muted">
					Jours actifs par semaine
				</Text>
				{last && (
					<Text className="text-sm text-muted">
						Cette semaine : {last.active} sur {last.days}
					</Text>
				)}
			</View>
			<View className="flex-row items-end gap-2">
				{props.weeks.map((week, index) => {
					const current = index === props.weeks.length - 1;
					return (
						<View
							key={week.week}
							className="flex-1 items-center gap-1"
							accessible
							accessibilityLabel={`Semaine du ${format(dateOfDayKey(week.week), "d MMMM", { locale: fr })} : ${week.active} jour${week.active > 1 ? "s" : ""} actif${week.active > 1 ? "s" : ""}`}
						>
							<View
								className="w-full justify-end overflow-hidden rounded-md bg-default"
								style={{ height: BAR_HEIGHT }}
							>
								<View
									className={cn(
										"w-full rounded-md bg-accent",
										current && "opacity-60",
									)}
									style={{
										height: Math.max(
											week.active > 0 ? 4 : 0,
											(week.active / 7) * BAR_HEIGHT,
										),
									}}
								/>
							</View>
							{/* Eight dates side by side, about 34 pt each: kept at their size so that they stay on
							    one line and the bars aligned (each bar's label reads the whole date) */}
							<Text
								className="text-xs text-muted"
								numberOfLines={1}
								maxFontSizeMultiplier={1}
							>
								{format(dateOfDayKey(week.week), "d/MM")}
							</Text>
						</View>
					);
				})}
			</View>
		</View>
	);
}
