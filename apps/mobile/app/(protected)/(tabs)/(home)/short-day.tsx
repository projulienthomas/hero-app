import { View } from "react-native";

import { LinkRow } from "@/components/home-now";
import { SectionLabel } from "@/components/home-section";
import { RoutineDone } from "@/components/routine-done";
import { Screen, ScreenMessage } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { aboutText } from "@/lib/dashboard/duration";
import { useDayTasks } from "@/lib/dashboard/use-day-tasks";
import { useHomeData, useNow } from "@/lib/dashboard/use-home-data";

// « Je n’ai que 3 minutes »: the days of the program that fit in them, the short versions the user wrote
// first. The app shortens nothing by itself, and what is done here checks nothing else off.
export default function ShortDay() {
	const { now } = useNow();
	const home = useHomeData(now);
	const tasks = useDayTasks(home, now);

	if (!home.isLoading && tasks.short.length === 0) {
		return (
			<ScreenMessage message="Aucune séance de ton programme ne tient en 3 minutes pour l’instant." />
		);
	}
	const [first, ...others] = tasks.short;
	const minutes = first ? tasks.context.minutesOf(first.id) : null;
	const isKnown = first !== undefined && tasks.context.isKnown(first.id);

	return (
		<Screen edges={[]} contentContainerClassName="gap-6">
			{first && (
				<View className="gap-5 rounded-card bg-surface p-5">
					<View className="gap-1">
						<Text className="text-xl font-semibold" accessibilityRole="header">
							{first.name}
						</Text>
						{minutes !== null && (
							<Text className="text-base text-muted">{aboutText(minutes)}</Text>
						)}
					</View>
					<View className="gap-2">
						{isKnown && <RoutineDone dayId={first.id} />}
						<Button
							variant={isKnown ? "ghost" : "primary"}
							size={isKnown ? "sm" : "md"}
							onPress={() => tasks.open({ kind: "next", day: first })}
						>
							<Button.Label>
								{isKnown ? "Voir ou faire autrement" : "Commencer"}
							</Button.Label>
						</Button>
					</View>
				</View>
			)}
			{others.length > 0 && (
				<View className="gap-2">
					<SectionLabel label="Ou bien" />
					<View className="rounded-card bg-surface px-4">
						{others.map((day, index) => (
							<LinkRow
								key={day.id}
								label={day.name}
								isFirst={index === 0}
								onPress={() => tasks.open({ kind: "next", day })}
							/>
						))}
					</View>
				</View>
			)}
			<Text className="px-1 text-sm text-muted">
				C’est noté à part : le reste de ta journée ne change pas.
			</Text>
		</Screen>
	);
}
