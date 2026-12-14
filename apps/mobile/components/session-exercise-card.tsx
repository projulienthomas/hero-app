import { ChevronRightIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { formatNumber } from "@/lib/journal/values";
import { numberedWorkingSets } from "@/lib/logged-sets";
import { distanceText, durationText } from "@/lib/program/dose-text";
import type { LoggedExercise } from "@/lib/queries/types";
import { effortText, feelText } from "@/lib/session/feel";
import { useThemeColors } from "@/lib/theme";

const OTHER_KINDS = [
	["warmup", "échauffement"],
	["drop", "drop"],
	["cheat", "reps trichées"],
	["switch", "switch"],
	["mini", "mini-série"],
] as const;

// An exercise logged in the session: its working sets (with their hold and distance), how many of the
// other kinds, its effort and ressenti, its note
export function SessionExerciseCard(props: {
	exercise: LoggedExercise;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const exercise = props.exercise;
	// Sets saved without reps are left out before numbering; both sides of a set carry its number
	const workingSets = numberedWorkingSets(exercise.logged_sets);
	const others = OTHER_KINDS.map(([kind, label]) => {
		const count = exercise.logged_sets.filter(
			(set) => set.kind === kind,
		).length;
		return count > 0 ? `${count} × ${label}` : null;
	}).filter(Boolean);
	const felt = [effortText(exercise.effort), feelText(exercise.feel)]
		.filter(Boolean)
		.join(" · ");

	return (
		<Pressable
			onPress={props.onPress}
			className="mb-4 overflow-hidden rounded-xl border border-default/20 bg-background shadow-sm"
		>
			<View className="mb-3 flex-row items-center justify-between">
				<View className="flex-1">
					<Text className="text-lg font-bold">{exercise.movement.name}</Text>
				</View>
				<ChevronRightIcon size={20} color={colors.mutedForeground} />
			</View>

			<View className="mb-3">
				<View className="w-full flex-row gap-2">
					{workingSets.map((set, index) => {
						return (
							<View
								key={index}
								className="flex-1 rounded-lg border border-foreground/10 bg-foreground/5 px-3 py-2"
							>
								<Text className="text-xs font-medium">
									Série {set.number}
									{set.side === "left"
										? " · G"
										: set.side === "right"
											? " · D"
											: ""}
								</Text>
								<Text className="text-sm font-bold">
									{set.duration_seconds != null
										? `${set.duration_seconds} s`
										: `${set.reps} reps`}
								</Text>
								{set.hold_seconds ? (
									<Text className="text-xs text-muted">
										tenue {durationText(set.hold_seconds)}
									</Text>
								) : null}
								{set.distance_m ? (
									<Text className="text-xs text-muted">
										{distanceText(set.distance_m)}
									</Text>
								) : null}
								{/* Nothing to show for a set done without a load */}
								{set.weight > 0 && (
									<Text className="text-xs text-muted">
										{formatNumber(set.weight)} kg
									</Text>
								)}
							</View>
						);
					})}
				</View>
			</View>

			{felt !== "" && (
				<Text className="mb-3 text-xs text-muted">
					{felt.replace(/^./, (c) => c.toUpperCase())}
				</Text>
			)}

			{others.length > 0 && (
				<Text className="mb-3 text-xs text-muted">{others.join(" · ")}</Text>
			)}

			{exercise.comment && (
				<View className="mb-4 rounded-lg bg-default/20">
					<Text className="text-sm">{exercise.comment}</Text>
				</View>
			)}
		</Pressable>
	);
}
