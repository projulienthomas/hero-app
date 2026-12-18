import { useRouter } from "expo-router";
import type { ComponentType } from "react";
import { View } from "react-native";

import { DayStrip } from "@/components/day-strip";
import { HomeSection, SectionLabel } from "@/components/home-section";
import {
	MilestoneList,
	RecordList,
	RegularityLines,
} from "@/components/motivation";
import {
	PathwayCard,
	ProposalRow,
	proposalText,
	type PathwayWithOverview,
} from "@/components/pathway-summary";
import {
	NextDayCard,
	TodayCard,
	WeekCard,
	type Starter,
} from "@/components/today-card";
import { Text } from "@/components/ui/text";
import { trendOf } from "@/lib/journal/aggregates";
import {
	isWatchProposal,
	pinnedTrend,
	remainingCriteria,
	type DashboardContext,
	type WidgetId,
} from "@/lib/dashboard/registry";
import {
	displayValue,
	formatNumber,
	latestEntry,
	type Entry,
} from "@/lib/journal/values";
import { cn } from "@/lib/utils";

/** What the home screen read and computed, handed to every widget */
export type HomeWidgetData = Omit<DashboardContext, "pathways"> & {
	now: Date;
	pathways: PathwayWithOverview[];
	entries: Entry[];
};

export type WidgetProps = { data: HomeWidgetData; starter: Starter };

const rounded = (value: number) => formatNumber(Math.round(value * 10) / 10);

// « Points de vigilance »: the watch rules that hold, for each pathway, in the user's words
function WatchAlerts(props: WidgetProps) {
	const alerts = props.data.pathways.filter((item) =>
		isWatchProposal(item.overview.proposal),
	);
	return (
		<View className="gap-2">
			<SectionLabel label="Points de vigilance" />
			<View>
				{alerts.map((item) => {
					const text = proposalText(item);
					return text ? (
						<ProposalRow key={item.pathway.id} item={item} text={text} />
					) : null;
				})}
			</View>
		</View>
	);
}

function TodayActions(props: WidgetProps) {
	return (
		<TodayCard
			plan={props.data.plan}
			now={props.data.now}
			starter={props.starter}
		/>
	);
}

function NextSession(props: WidgetProps) {
	return <NextDayCard day={props.data.plan.next} starter={props.starter} />;
}

function WeekSchedule(props: WidgetProps) {
	return (
		<WeekCard
			plan={props.data.plan}
			now={props.data.now}
			starter={props.starter}
		/>
	);
}

// « Mon parcours »: the current stage and what is left to pass it, then the other tracks
function StageProgress(props: WidgetProps) {
	const main = props.data.pathways[0] ?? null;
	return (
		<PathwayCard
			main={main}
			tracks={props.data.pathways.slice(1)}
			remaining={remainingCriteria(main?.overview.evaluation ?? null)}
			hideWatch
		/>
	);
}

// « Mes sensations »: each pinned indicator, its latest value and its last 7 days against the 7 before
function PinnedIndicators(props: WidgetProps) {
	const router = useRouter();
	const today = props.data.today;
	return (
		<HomeSection
			label="Mes sensations"
			link={{
				label: "Tout voir",
				hint: "Ouvre ta progression",
				onPress: () => router.push("/progress"),
			}}
		>
			{props.data.pinned.map((indicator, index) => {
				const latest = latestEntry(props.data.entries, indicator.id, today);
				const trend = pinnedTrend(indicator, props.data.entries, today);
				const tone = trend
					? trendOf(trend.delta, indicator.lower_is_better)
					: null;
				const span = indicator.cadence === "weekly" ? "4 sem." : "7 j";
				const unit = indicator.unit ? ` ${indicator.unit}` : "";
				const line =
					trend && trend.current !== null
						? `${rounded(trend.current)}${unit} en moyenne sur ${span}${
								trend.previous !== null
									? ` · ${rounded(trend.previous)}${unit} avant`
									: ""
							}`
						: latest
							? null
							: "Aucune valeur pour l’instant";
				return (
					<View
						key={indicator.id}
						className={cn(
							"gap-0.5 py-3",
							index > 0 && "border-t border-border",
						)}
						accessible
						accessibilityLabel={[
							indicator.name,
							latest
								? `dernière valeur ${displayValue(indicator, latest)}`
								: null,
							line,
						]
							.filter(Boolean)
							.join(", ")}
					>
						<View className="flex-row items-baseline justify-between gap-3">
							<Text className="flex-1 text-base font-medium">
								{indicator.name}
							</Text>
							{latest ? (
								<Text className="text-base font-semibold">
									{displayValue(indicator, latest)}
								</Text>
							) : null}
						</View>
						{line ? (
							<Text
								className={cn(
									"text-sm text-muted",
									tone?.tone === "good" && "text-success-text",
								)}
							>
								{line}
							</Text>
						) : null}
					</View>
				);
			})}
		</HomeSection>
	);
}

// « Régularité »: the seven days of the week and the regularity against what the plan expects, with
// « Tout voir ». While a watch rule holds, only the facts: no streak.
function Regularity(props: WidgetProps) {
	const router = useRouter();
	return (
		<View className="gap-2">
			<SectionLabel
				label="Régularité"
				link={{
					label: "Tout voir",
					hint: "Ouvre ta progression",
					onPress: () => router.push("/progress"),
				}}
			/>
			<View className="gap-3 rounded-card bg-surface p-4">
				<DayStrip statuses={props.data.statuses} today={props.data.today} />
				<RegularityLines regularity={props.data.regularity} />
			</View>
		</View>
	);
}

const progressLink = (router: ReturnType<typeof useRouter>) => ({
	label: "Tout voir",
	hint: "Ouvre ta progression",
	onPress: () => router.push("/progress"),
});

// « Jalons franchis »: the stages passed and the goals achieved in the last two weeks
function Milestones(props: WidgetProps) {
	const router = useRouter();
	return (
		<HomeSection label="Jalons franchis" link={progressLink(router)}>
			<MilestoneList milestones={props.data.milestones.slice(0, 3)} />
		</HomeSection>
	);
}

// « Records »: the personal records set in the last two weeks
function Records(props: WidgetProps) {
	const router = useRouter();
	return (
		<HomeSection label="Records" link={progressLink(router)}>
			<RecordList records={props.data.records.slice(0, 3)} />
		</HomeSection>
	);
}

/** The component of each widget of lib/dashboard/registry.ts */
export const WIDGET_COMPONENTS: Record<WidgetId, ComponentType<WidgetProps>> = {
	watch_alerts: WatchAlerts,
	today_actions: TodayActions,
	next_session: NextSession,
	week_schedule: WeekSchedule,
	stage_progress: StageProgress,
	pinned_indicators: PinnedIndicators,
	regularity: Regularity,
	milestones: Milestones,
	records: Records,
};
