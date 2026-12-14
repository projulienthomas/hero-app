import { Flag, Medal, Target } from "lucide-react-native";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import type { Milestone } from "@/lib/motivation/milestones";
import { recordLabel, type PersonalRecord } from "@/lib/motivation/records";
import { regularityLines, type Regularity } from "@/lib/motivation/regularity";
import { shortDay } from "@/lib/pathway/explain";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The three pillars of motivation as the home screen's widgets and the Progression screen show them:
// the regularity against what the plan expects, the milestones passed, the personal records. Facts in
// the user's terms, never advice (docs/PRODUCT.md, principle 7).

/** The regularity's sentences: the first one stands out */
export function RegularityLines(props: { regularity: Regularity }) {
	const lines = regularityLines(props.regularity);
	return (
		<View className="gap-0.5">
			{lines.map((line, index) => (
				<Text
					key={line}
					className={cn("text-sm", index === 0 ? "font-medium" : "text-muted")}
				>
					{line}
				</Text>
			))}
		</View>
	);
}

/** « Jalons franchis »: one row per milestone, its day on the right */
export function MilestoneList(props: { milestones: Milestone[] }) {
	const colors = useThemeColors();
	return (
		<View>
			{props.milestones.map((milestone, index) => {
				const Icon = milestone.kind === "goal" ? Target : Flag;
				return (
					<View
						key={`${milestone.kind}-${milestone.id}`}
						className={cn(
							"flex-row items-center gap-3 py-3",
							index > 0 && "border-t border-border",
						)}
						accessible
						accessibilityLabel={`${milestone.subtitle} : ${milestone.title}, le ${shortDay(milestone.day)}`}
					>
						<Icon size={18} color={colors.brand} />
						<View className="flex-1">
							<Text className="text-base font-medium">{milestone.title}</Text>
							<Text className="text-sm text-muted">{milestone.subtitle}</Text>
						</View>
						<Text className="text-sm text-muted">
							{shortDay(milestone.day)}
						</Text>
					</View>
				);
			})}
		</View>
	);
}

/** The personal records: the movement, the kind of record and its value, its day */
export function RecordList(props: { records: PersonalRecord[] }) {
	const colors = useThemeColors();
	return (
		<View>
			{props.records.map((record, index) => (
				<View
					key={`${record.movementId}-${record.kind}`}
					className={cn(
						"flex-row items-center gap-3 py-3",
						index > 0 && "border-t border-border",
					)}
					accessible
					accessibilityLabel={`${record.movementName}, ${recordLabel(record.kind)} : ${record.text}, le ${shortDay(record.day)}`}
				>
					<Medal size={18} color={colors.mutedForeground} />
					<View className="flex-1">
						<Text className="text-base font-medium">{record.movementName}</Text>
						<Text className="text-sm text-muted">
							{recordLabel(record.kind)} · {shortDay(record.day)}
						</Text>
					</View>
					<Text className="text-base font-semibold">{record.text}</Text>
				</View>
			))}
		</View>
	);
}
