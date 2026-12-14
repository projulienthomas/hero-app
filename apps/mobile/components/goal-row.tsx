import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import {
	Check,
	ChevronRight,
	CircleDashed,
	Hourglass,
	Minus,
} from "lucide-react-native";
import { Alert, Pressable, View } from "react-native";

import { ProgressRing } from "@/components/progress-ring";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import type { GoalProgress } from "@/lib/goals/evaluate";
import { goalCelebration } from "@/lib/motivation/milestones";
import { shortDay } from "@/lib/pathway/explain";
import { useSetGoalAchieved } from "@/lib/queries/plans";
import type { GoalRow as Goal } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

const ICON = 30;

// The state of a goal at a glance: a check once the user said it is reached, a ring toward its rule,
// an hourglass while there is not enough data yet, a dashed circle for what only the user can say
function GoalIcon(props: { result: GoalProgress<Goal> }) {
	const colors = useThemeColors();
	const status = props.result.status;
	const box = { width: ICON, height: ICON };

	if (status === "achieved") {
		return (
			<View
				style={box}
				className="items-center justify-center rounded-full bg-accent"
			>
				<Check size={16} color={colors.accentForeground} strokeWidth={2.5} />
			</View>
		);
	}
	if (status === "insufficient_data") {
		return (
			<View
				style={box}
				className="items-center justify-center rounded-full bg-default"
			>
				<Hourglass size={14} color={colors.mutedForeground} />
			</View>
		);
	}
	if (status === "to_confirm") {
		return (
			<View style={box} className="items-center justify-center">
				<CircleDashed size={ICON - 2} color={colors.mutedForeground} />
			</View>
		);
	}
	if (status === "not_followed") {
		return (
			<View
				style={box}
				className="items-center justify-center rounded-full bg-default"
			>
				<Minus size={14} color={colors.mutedForeground} />
			</View>
		);
	}
	return (
		<ProgressRing
			value={props.result.progress ?? 0}
			size={ICON}
			strokeWidth={3.5}
		/>
	);
}

// One goal: its title, where it stands in one sentence, its target day, and « C’est atteint » once
// its rule holds or when it is manual. The user marks a goal reached; the app never does.
export function GoalRow(props: {
	result: GoalProgress<Goal>;
	onPress: () => void;
	onAchieve: () => void;
	isPending?: boolean;
}) {
	const colors = useThemeColors();
	const result = props.result;
	const goal = result.goal;
	const canAchieve = result.status === "met" || result.status === "to_confirm";
	const details = [
		result.status === "met" ? `${result.text} · règle remplie` : result.text,
		goal.target_date && !goal.achieved_at
			? `d’ici le ${shortDay(goal.target_date)}`
			: null,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<View className="gap-2 py-3">
			<Pressable
				onPress={props.onPress}
				accessibilityRole="button"
				accessibilityLabel={`${goal.title}, ${details}`}
				className="flex-row items-center gap-3 active:opacity-70"
			>
				<GoalIcon result={result} />
				<View className="flex-1 gap-0.5">
					<Text
						className={cn(
							"text-base font-medium",
							goal.achieved_at && "text-muted",
						)}
					>
						{goal.title}
					</Text>
					<Text className="text-sm text-muted">{details}</Text>
				</View>
				<ChevronRight size={16} color={colors.mutedForeground} />
			</Pressable>
			{canAchieve && (
				<Button
					size="sm"
					variant="secondary"
					className="ml-[42px] self-start"
					isDisabled={props.isPending}
					onPress={props.onAchieve}
				>
					<Check size={14} color={colors.foreground} />
					<Button.Label>C’est atteint</Button.Label>
				</Button>
			)}
		</View>
	);
}

// « C’est atteint », asked first: the goal stays in its list, checked (Plan et objectifs, Mon plan)
export function useAchieveGoal() {
	const setAchieved = useSetGoalAchieved();
	const confirm = (id: string, title: string) =>
		Alert.alert(
			`« ${title} » est atteint ?`,
			"Il reste dans la liste, coché. Tu peux revenir dessus depuis l’objectif.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "C’est atteint",
					onPress: () =>
						setAchieved.mutate(
							{ id, achievedAt: new Date().toISOString() },
							{
								// A goal achieved is a milestone, celebrated soberly
								onSuccess: () => {
									Haptics.notificationAsync(
										Haptics.NotificationFeedbackType.Success,
									);
									const alert = goalCelebration(title);
									Alert.alert(alert.title, alert.message);
								},
								onError: (error) =>
									Alert.alert(
										"Erreur",
										errorMessage(error, "Impossible d’enregistrer."),
									),
							},
						),
				},
			],
		);
	return { confirm, isPending: setAchieved.isPending };
}
