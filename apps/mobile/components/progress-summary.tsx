import { useRouter } from "expo-router";
import {
	CalendarDays,
	LineChart,
	ChevronRight,
	Flame,
	Gauge,
	Trophy,
	type LucideIcon,
} from "lucide-react-native";
import { Pressable, View, type ViewProps } from "react-native";

import { SectionLabel } from "@/components/home-section";
import {
	MilestoneList,
	RecordList,
	RegularityLines,
} from "@/components/motivation";
import { IndicatorName } from "@/components/indicator-help";
import { ProgressRing } from "@/components/progress-ring";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { WeekSummaryCard } from "@/components/week-summary-card";
import { WeeklyBars } from "@/components/weekly-bars";
import {
	compareToStart,
	seriesOf,
	trendOf,
	type StartComparison,
} from "@/lib/journal/aggregates";
import { addDays, dayKeyOf } from "@/lib/journal/dates";
import { pinnedIndicators, type Indicator } from "@/lib/journal/indicators";
import {
	displayValue,
	formatNumber,
	latestEntry,
	type Entry,
} from "@/lib/journal/values";
import { errorMessage } from "@/lib/errors";
import { milestones } from "@/lib/motivation/milestones";
import { personalRecords, showsTrophies } from "@/lib/motivation/records";
import {
	regularity,
	watchHolds,
	withProgramStart,
} from "@/lib/motivation/regularity";
import { shortDay } from "@/lib/pathway/explain";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import {
	currentPathways,
	overviewOf,
	stageLinks,
} from "@/lib/pathway/overview";
import { dayStatuses, weeklyActiveDays } from "@/lib/pathway/streaks";
import { PATHWAY_HISTORY_DAYS, usePathwayData } from "@/lib/queries/pathways";
import { useGoals } from "@/lib/queries/plans";
import { useRecordRows } from "@/lib/queries/records";
import { useLastSession, useSessionsCount } from "@/lib/queries/sessions";
import { useTrophies } from "@/lib/queries/trophies";
import { useThemeColors } from "@/lib/theme";

// Weekly bars look back a year at most, as the home screen does
const HISTORY_DAYS = PATHWAY_HISTORY_DAYS;
const WEEKS_SHOWN = 8;
// The most recent records listed
const RECORDS_SHOWN = 10;

const rounded = (value: number) => formatNumber(Math.round(value * 10) / 10);

/** When a value was noted: "aujourd’hui", "hier", "le 3 déc.", "semaine du 30 nov." */
function whenText(indicator: Indicator, date: string, today: string): string {
	if (indicator.cadence === "weekly") return `semaine du ${shortDay(date)}`;
	if (date === today) return "aujourd’hui";
	if (date === addDays(today, -1)) return "hier";
	return `le ${shortDay(date)}`;
}

// A pinned indicator: its latest value, and for a note or a number its average now against its
// beginning ("3,1 en moyenne sur 7 jours · 5,4 au début")
function PinnedRow(props: {
	indicator: Indicator;
	latest: Entry | null;
	comparison: StartComparison | null;
	today: string;
}) {
	const indicator = props.indicator;
	const weekly = indicator.cadence === "weekly";
	const span = weekly ? "4 semaines" : "7 jours";
	const unit = indicator.unit ? ` ${indicator.unit}` : "";
	const comparison = props.comparison;
	const trend = comparison
		? trendOf(comparison.delta, indicator.lower_is_better)
		: null;

	return (
		<View className="gap-0.5">
			<View className="flex-row items-baseline justify-between gap-3">
				<IndicatorName
					indicator={indicator}
					className="text-base font-medium"
				/>
				{props.latest ? (
					<Text className="text-base font-semibold">
						{displayValue(indicator, props.latest)}
					</Text>
				) : null}
			</View>
			<Text className="text-sm text-muted">
				{props.latest
					? `Dernière valeur : ${whenText(indicator, props.latest.entry_date, props.today)}`
					: "Aucune valeur pour l’instant"}
			</Text>
			{comparison && comparison.current !== null && (
				<Text className="text-sm text-muted">
					<Text
						className={
							trend?.tone === "good"
								? "text-sm font-semibold text-success-text"
								: "text-sm font-semibold"
						}
					>
						{rounded(comparison.current)}
						{unit}
					</Text>{" "}
					en moyenne sur {span}
					{comparison.start !== null &&
						` · ${rounded(comparison.start)}${unit} au début`}
				</Text>
			)}
		</View>
	);
}

// One figure among the tiles: an icon, its label, and the figure with its unit
function Tile(props: {
	icon: LucideIcon;
	label: string;
	children: ViewProps["children"];
}) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<View className="flex-1 justify-between gap-2 rounded-card bg-surface p-3">
			<View className="flex-row items-center gap-1">
				<Icon size={15} color={colors.mutedForeground} />
				<Text className="text-xs text-muted">{props.label}</Text>
			</View>
			{props.children}
		</View>
	);
}

function LinkRow(props: {
	icon: LucideIcon;
	label: string;
	isFirst: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={
				props.isFirst
					? "min-h-14 flex-row items-center gap-3 py-3 active:opacity-70"
					: "min-h-14 flex-row items-center gap-3 border-t border-border py-3 active:opacity-70"
			}
		>
			<Icon size={22} color={colors.foreground} />
			<Text className="flex-1 text-base">{props.label}</Text>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The « Synthèse » view of the Progrès tab: the pinned indicators first, the regularity of the last
// weeks, the figures (sessions, trophies, body weight), the week's summary to copy or share, and the links to the statistics and the
// day-by-day view. `header` stays above the scrolling part (the view picker).
export function ProgressSummary(props: { header: ViewProps["children"] }) {
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const since = addDays(today, -(HISTORY_DAYS - 1));

	// The pathways, the journal, the year's sessions and the programs: shared with the home screen
	const data = usePathwayData(today);
	const sessionsRange = data.sessions;
	const indicatorsQuery = data.indicators;
	const entriesQuery = data.entries;
	const sessionsCount = useSessionsCount();
	const trophiesQuery = useTrophies();
	const lastSession = useLastSession();
	const goals = useGoals();
	const recordRows = useRecordRows();

	const facts = sessionFacts(sessionsRange.data ?? []);
	const allIndicators = indicatorsQuery.data ?? [];
	const entries = entriesQuery.data ?? [];
	const statuses = dayStatuses(since, today, facts, allIndicators, entries);

	// The regularity against what the plan expects: the days due now, from their program's creation
	const pathways = data.pathways.data ?? [];
	const programs = data.programs.data ?? [];
	const links = stageLinks(pathways, today);
	const followed = currentPathways(pathways).map((pathway) => ({
		overview: overviewOf(
			pathway,
			{
				today,
				indicators: allIndicators,
				entries,
				sessions: facts,
				programDays: criteriaDays(programs),
				performances: data.performances,
			},
			data.snoozes,
		),
	}));
	const regular = regularity({
		today,
		days: withProgramStart(
			activeDays(programs, links.stageDays, links.states),
			programs,
		),
		sessions: facts,
		indicators: allIndicators,
		entries,
		statuses,
		watch: watchHolds(followed),
	});
	const passed = milestones(pathways, goals.data ?? []);
	// The most recent records first
	const records = personalRecords(recordRows.data ?? [])
		.sort((a, b) => b.day.localeCompare(a.day))
		.slice(0, RECORDS_SHOWN);

	const pinned = pinnedIndicators(allIndicators).map((indicator) => {
		const weekly = indicator.cadence === "weekly";
		const numeric = indicator.kind === "scale" || indicator.kind === "number";
		return {
			indicator,
			latest: latestEntry(entries, indicator.id, today),
			comparison: numeric
				? compareToStart(
						seriesOf(entries, indicator.id, null),
						today,
						weekly ? 28 : 7,
						weekly ? 4 : 7,
					)
				: null,
		};
	});

	const trophies = trophiesQuery.data ?? [];
	// The strength trophies only once the user did a movement that has some
	const withTrophies = showsTrophies(trophies, recordRows.data ?? []);
	const achievedTrophies = trophies.filter((t) => t.achieved).length;
	const weight = lastSession.data?.body_weight ?? null;

	return (
		// The native tab bar leaves room for itself at the bottom
		<Screen
			edges={[]}
			contentContainerClassName="gap-6"
			header={props.header}
			state={{
				isLoading: data.isLoading,
				error:
					data.error &&
					errorMessage(data.error, "Impossible de charger ta progression."),
				onRetry: data.refetch,
			}}
		>
			{pinned.length > 0 && (
				<View className="gap-2">
					<SectionLabel label="Indicateurs épinglés" />
					<View className="gap-4 rounded-card bg-surface p-4">
						{pinned.map((row) => (
							<PinnedRow
								key={row.indicator.id}
								indicator={row.indicator}
								latest={row.latest}
								comparison={row.comparison}
								today={today}
							/>
						))}
					</View>
				</View>
			)}

			<View className="gap-2">
				<SectionLabel label="Régularité" />
				<View className="rounded-card bg-surface p-4">
					<RegularityLines regularity={regular} />
				</View>
				<WeeklyBars weeks={weeklyActiveDays(statuses, today, WEEKS_SHOWN)} />
			</View>

			{passed.length > 0 && (
				<View className="gap-2">
					<SectionLabel label="Jalons franchis" />
					<View className="rounded-card bg-surface px-4">
						<MilestoneList milestones={passed} />
					</View>
				</View>
			)}

			{records.length > 0 && (
				<View className="gap-2">
					<SectionLabel label="Records" />
					<View className="rounded-card bg-surface px-4">
						<RecordList records={records} />
					</View>
				</View>
			)}

			<View className="gap-2">
				<SectionLabel label="En chiffres" />
				<View className="flex-row gap-3">
					<Tile icon={Flame} label="Séances">
						<Text className="text-2xl font-semibold">
							{sessionsCount.data ?? "–"}
						</Text>
					</Tile>
					<Tile icon={Gauge} label="Poids">
						<Text className="text-2xl font-semibold">
							{weight ? formatNumber(weight) : "–"}
							{weight ? <Text className="text-sm text-muted"> kg</Text> : null}
						</Text>
					</Tile>
				</View>
			</View>

			{withTrophies && (
				<View className="gap-2">
					<SectionLabel label="Trophées force" />
					<Pressable
						onPress={() => router.push("/trophies")}
						accessibilityRole="button"
						accessibilityLabel={`Trophées : ${achievedTrophies} sur ${trophies.length}`}
						className="flex-row items-center gap-3 rounded-card bg-surface p-4 active:opacity-70"
					>
						<ProgressRing
							value={
								trophies.length > 0 ? achievedTrophies / trophies.length : 0
							}
							size={30}
							strokeWidth={3.5}
						/>
						<View className="flex-1">
							<Text className="text-base font-medium">
								{achievedTrophies} sur {trophies.length}
							</Text>
							<Text className="text-sm text-muted">
								Paliers de force, par mouvement
							</Text>
						</View>
						<Trophy size={18} color={colors.mutedForeground} />
					</Pressable>
				</View>
			)}

			<View className="gap-2">
				<SectionLabel label="Résumé de la semaine" />
				<WeekSummaryCard />
			</View>

			<View className="rounded-card bg-surface px-4">
				<LinkRow
					icon={LineChart}
					label="Statistiques"
					isFirst
					onPress={() => router.push("/stats")}
				/>
				<LinkRow
					icon={CalendarDays}
					label="Jour par jour"
					isFirst={false}
					onPress={() => router.push("/days")}
				/>
			</View>
		</Screen>
	);
}
