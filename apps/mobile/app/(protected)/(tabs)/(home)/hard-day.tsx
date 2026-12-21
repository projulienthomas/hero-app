import { useRouter } from "expo-router";
import { View } from "react-native";

import { LinkRow } from "@/components/home-now";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useDayChoice } from "@/lib/dashboard/use-day-choice";
import { useDayTasks } from "@/lib/dashboard/use-day-tasks";
import { useHomeData, useNow } from "@/lib/dashboard/use-home-data";
import { shownPathway } from "@/lib/pathway/home";

// « Journée difficile »: opening it writes nothing and changes nothing. The consignes the user wrote for
// the stage come first; then less to do, a word in the journal, or stopping there for today.
export default function HardDay() {
	const router = useRouter();
	const { now } = useNow();
	const home = useHomeData(now);
	const tasks = useDayTasks(home, now);
	const { update } = useDayChoice();
	const stageId = shownPathway(home.followed)?.overview.state.stageId ?? null;

	const stop = () => {
		update({ stoppedOn: home.today });
		router.back();
	};

	return (
		<Screen edges={[]} contentContainerClassName="gap-6">
			<Text className="text-base text-muted">
				Rien ne change tout seul : c’est toi qui choisis la suite.
			</Text>
			{stageId && (
				<View className="gap-5 rounded-card bg-surface p-5">
					<View className="gap-1">
						<Text className="text-xl font-semibold" accessibilityRole="header">
							Commence par tes consignes
						</Text>
						<Text className="text-base text-muted">
							Ce que ton programme prévoit pour ces jours-là.
						</Text>
					</View>
					<Button onPress={() => router.push(`/stage/${stageId}`)}>
						<Button.Label>Lire les consignes</Button.Label>
					</Button>
				</View>
			)}
			<View className="rounded-card bg-surface px-4">
				{home.indicators.length > 0 && (
					<LinkRow
						label="Noter ce que je ressens"
						isFirst
						onPress={() => router.push("/journal")}
					/>
				)}
				{tasks.short.length > 0 && (
					<LinkRow
						label="Faire quelque chose de court"
						isFirst={home.indicators.length === 0}
						onPress={() => router.push("/short-day")}
					/>
				)}
				<LinkRow
					label="M’arrêter là pour aujourd’hui"
					hint="Rien n’est noté, tu reprendras au même endroit"
					isFirst={home.indicators.length === 0 && tasks.short.length === 0}
					onPress={stop}
				/>
			</View>
		</Screen>
	);
}
