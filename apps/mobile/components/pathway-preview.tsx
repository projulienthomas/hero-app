import { View } from "react-native";

import { FoldRow } from "@/components/fold";
import { Text } from "@/components/ui/text";
import { plural, shortDay } from "@/lib/pathway/explain";
import type { DayKey } from "@/lib/pathway/model";
import type { PathwayPreview } from "@/lib/pathway/preview";
import {
	capitalized,
	lengthText,
	startDates,
	stageWord,
} from "@/lib/pathway/start";
import type { PathwayDetail } from "@/lib/queries/types";

function Heading(props: { children: string }) {
	return (
		<Text className="text-sm font-medium text-muted" accessibilityRole="header">
			{props.children}
		</Text>
	);
}

// The dates a start on `day` gives: the reminders that follow it, the reference period that does not
// unless the user says so. Nothing when the pathway has neither.
export function StartDates(props: {
	pathway: PathwayDetail;
	day: DayKey;
	/** The reference period is shown apart, with the choice to move it */
	hideReference?: boolean;
}) {
	const dates = startDates(props.pathway, props.day);
	return (
		<>
			{dates.moving.length > 0 && (
				<View className="gap-1.5">
					<Heading>Rappels, comptés depuis le départ</Heading>
					{dates.moving.map((item, index) => (
						<View key={index} className="flex-row gap-3">
							<Text className="flex-1 text-sm" numberOfLines={2}>
								{item.label}
							</Text>
							<Text className="text-sm text-muted">{shortDay(item.day)}</Text>
						</View>
					))}
				</View>
			)}
			{dates.fixed && !props.hideReference && (
				<View className="gap-1.5">
					<Heading>Ne change pas avec le départ</Heading>
					<Text className="text-sm">
						{`Période de référence du ${shortDay(dates.fixed.from)} au ${shortDay(dates.fixed.to)}`}
					</Text>
				</View>
			)}
		</>
	);
}

// The whole pathway before it starts, to read as long as one wants: a line per stage with its length,
// unfolded into the sessions of a typical week and what it takes to move on; then what to watch, and
// the dates. Reading it writes nothing.
export function PathwayPreviewCard(props: {
	pathway: PathwayDetail;
	preview: PathwayPreview;
	today: DayKey;
}) {
	const preview = props.preview;
	const word = stageWord(props.pathway.stages);
	const hasDates =
		props.pathway.reminders.length > 0 || props.pathway.baseline_from !== null;
	return (
		<View className="overflow-hidden rounded-card bg-surface">
			{preview.stages.map((stage, index) => (
				<FoldRow
					key={stage.stageId}
					isFirst={index === 0}
					title={stage.name}
					detail={[
						stage.expectedDays === null
							? null
							: capitalized(lengthText(stage.expectedDays)),
						stage.sessions.length > 0
							? plural(stage.sessions.length, "séance")
							: null,
					]
						.filter(Boolean)
						.join(" · ")}
				>
					<View className="gap-4">
						{stage.sessions.length > 0 && (
							<View className="gap-1.5">
								<Heading>Ce que tu fais</Heading>
								{stage.sessions.map((session) => (
									<View key={session.id}>
										<Text className="text-sm font-medium">{session.name}</Text>
										<Text className="text-sm text-muted">{session.rhythm}</Text>
									</View>
								))}
							</View>
						)}
						<View className="gap-1.5">
							<Heading>
								{index === preview.stages.length - 1
									? "Pour terminer"
									: "Pour passer à la suite"}
							</Heading>
							{stage.conditions.length === 0 && (
								<Text className="text-sm">Quand tu le décides.</Text>
							)}
							{stage.conditions.map((condition, i) => (
								<View key={i} className="gap-1">
									<Text className="text-sm">{`· ${condition.title}`}</Text>
									{condition.rules.map((rule, j) => (
										<Text key={j} className="pl-4 text-sm text-muted">
											{`· ${rule}`}
										</Text>
									))}
								</View>
							))}
						</View>
						{stage.watch.length > 0 && (
							<View className="gap-1.5">
								<Heading>À surveiller</Heading>
								{stage.watch.map((rule, i) => (
									<Text key={i} className="text-sm">{`· ${rule}`}</Text>
								))}
							</View>
						)}
					</View>
				</FoldRow>
			))}
			{preview.watch.length > 0 && (
				<FoldRow
					title="À surveiller"
					detail={`${plural(preview.watch.length, "règle")}, dans chaque ${word}`}
				>
					<View className="gap-1.5">
						{preview.watch.map((rule, i) => (
							<Text key={i} className="text-sm">{`· ${rule}`}</Text>
						))}
					</View>
				</FoldRow>
			)}
			{hasDates && (
				<FoldRow title="Dates" detail="Si tu commences aujourd’hui">
					<View className="gap-4">
						<StartDates pathway={props.pathway} day={props.today} />
					</View>
				</FoldRow>
			)}
		</View>
	);
}
