import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { useNavigation, useRouter } from "expo-router";
import { Flame, Gauge, Trophy } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AppState, Pressable, RefreshControl, View } from "react-native";

import { DayStrip } from "@/components/day-strip";
import { PathwaySummary, ProposalBanner } from "@/components/pathway-summary";
import { ProgressRing } from "@/components/progress-ring";
import { Screen } from "@/components/screen";
import { TimerHomeEntry } from "@/components/timer-home-entry";
import { TodayCard } from "@/components/today-card";
import { Text } from "@/components/ui/text";
import { WeeklyBars } from "@/components/weekly-bars";
import {
	compareToStart,
	seriesOf,
	trendOf,
	type StartComparison,
} from "@/lib/journal/aggregates";
import { addDays, dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import {
	activeIndicators,
	pinnedIndicators,
	type Indicator,
} from "@/lib/journal/indicators";
import {
	entryDateFor,
	formatNumber,
	indexEntries,
	journalProgress,
} from "@/lib/journal/values";
import { dayRing, dueToday } from "@/lib/pathway/cadence";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import {
	currentPathways,
	overviewOf,
	stageLinks,
} from "@/lib/pathway/overview";
import {
	activeDayCount,
	dayStatuses,
	streak,
	weeklyActiveDays,
} from "@/lib/pathway/streaks";
import { activeProgramOf, nextProgramDay } from "@/lib/program/rotation";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import {
	PATHWAY_HISTORY_DAYS,
	usePathways,
	useSnoozes,
} from "@/lib/queries/pathways";
import { useProfile } from "@/lib/queries/profile";
import { usePrograms } from "@/lib/queries/programs";
import {
	useLastSession,
	useSessionsCount,
	useSessionsRange,
} from "@/lib/queries/sessions";
import { useTrophies } from "@/lib/queries/trophies";
import { useThemeColors } from "@/lib/theme";

// Streaks and weekly bars look back a year at most (the pathway screens read the same range)
const HISTORY_DAYS = PATHWAY_HISTORY_DAYS;
const WEEKS_SHOWN = 8;

const rounded = (value: number) => formatNumber(Math.round(value * 10) / 10);

// A pinned indicator now against its beginning: "3,1 en moyenne sur 7 jours · 5,4 au début"
function StartComparisonRow(props: {
	indicator: Indicator;
	comparison: StartComparison;
}) {
	const weekly = props.indicator.cadence === "weekly";
	const span = weekly ? "4 semaines" : "7 jours";
	const unit = props.indicator.unit ? ` ${props.indicator.unit}` : "";
	const comparison = props.comparison;
	const trend = trendOf(comparison.delta, props.indicator.lower_is_better);

	return (
		<View className="gap-0.5">
			<Text className="text-sm font-medium">{props.indicator.name}</Text>
			{comparison.current === null ? (
				<Text className="text-sm text-muted">
					Aucune valeur sur les{" "}
					{weekly ? "4 dernières semaines" : "7 derniers jours"}
				</Text>
			) : (
				<Text className="text-sm text-muted">
					<Text
						className={
							trend?.tone === "good"
								? "text-sm font-semibold text-success"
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

// The home screen: today's sessions and journal first, then how the last days and weeks went
export default function Home() {
	const router = useRouter();
	const navigation = useNavigation();
	const queryClient = useQueryClient();
	const colors = useThemeColors();
	// The moment the screen computes from: refreshed on focus, when the app comes back, at midnight and
	// when a waiting day becomes available
	const [now, setNow] = useState(() => new Date());
	const today = dayKeyOf(now);
	const since = addDays(today, -(HISTORY_DAYS - 1));

	const profile = useProfile();
	const programs = usePrograms();
	const sessionsRange = useSessionsRange(since, today);
	const indicatorsQuery = useIndicators();
	const entriesQuery = useIndicatorEntries(null, today);
	const sessionsCount = useSessionsCount();
	const trophiesQuery = useTrophies();
	const lastSession = useLastSession();
	const pathwaysQuery = usePathways();
	const snoozes = useSnoozes();
	const [refreshing, setRefreshing] = useState(false);

	const facts = sessionFacts(sessionsRange.data ?? []);
	const pathways = pathwaysQuery.data ?? [];
	// A program day linked to stages is only due while one of them is current
	const links = stageLinks(pathways, today);
	const days = activeDays(programs.data ?? [], links.stageDays, links.states);
	const items = dueToday(days, facts, now);

	const allIndicators = indicatorsQuery.data ?? [];
	const indicators = activeIndicators(allIndicators);
	const entries = entriesQuery.data ?? [];
	const index = indexEntries(entries);
	const journal =
		indicators.length > 0 ? journalProgress(indicators, entries, today) : null;
	const ring = dayRing(items, journal ?? { filled: 0, total: 0 });
	const pinned = pinnedIndicators(allIndicators);

	// The active program's next day, among its days without a cadence (those are listed above). The
	// profile's active program when it is not archived, else the oldest one not archived.
	const activeProgram = activeProgramOf(
		programs.data ?? [],
		profile.data?.active_program_id ?? null,
	);
	const activeIds = new Set(days.map((day) => day.id));
	const freeDays = (activeProgram?.program_days ?? []).filter(
		(day) => day.cadence === "free" && activeIds.has(day.id),
	);
	const nextDayId = nextProgramDay(freeDays, sessionsRange.data ?? []);
	const nextDayRow = freeDays.find((day) => day.id === nextDayId);
	const nextDay =
		nextDayRow && activeProgram
			? {
					id: nextDayRow.id,
					name: nextDayRow.name,
					programName: activeProgram.name,
				}
			: null;

	const statuses = dayStatuses(since, today, facts, allIndicators, entries);

	// The pathways: the main one first, the others as parallel tracks
	const journalData = {
		today,
		indicators: allIndicators,
		entries,
		sessions: facts,
		// Archived programs' days too, for the names and the sessions a criterion counts
		programDays: criteriaDays(programs.data ?? []),
	};
	const followed = currentPathways(pathways).map((pathway) => ({
		pathway,
		overview: overviewOf(pathway, journalData, snoozes.data ?? {}),
	}));
	const currentStreak = streak(statuses, today);

	const comparisons = pinned
		.filter(
			(indicator) => indicator.kind === "scale" || indicator.kind === "number",
		)
		.map((indicator) => {
			const weekly = indicator.cadence === "weekly";
			return {
				indicator,
				comparison: compareToStart(
					seriesOf(entries, indicator.id, null),
					today,
					weekly ? 28 : 7,
					weekly ? 4 : 7,
				),
			};
		});

	const trophies = trophiesQuery.data ?? [];
	const achievedTrophies = trophies.filter((t) => t.achieved).length;
	const weight = lastSession.data?.body_weight ?? null;

	const isLoading =
		programs.isLoading ||
		sessionsRange.isLoading ||
		indicatorsQuery.isLoading ||
		entriesQuery.isLoading ||
		// Without the pathways, days linked to a stage would show as due
		pathwaysQuery.isLoading;
	const error =
		(!programs.data && programs.error) ||
		(!sessionsRange.data && sessionsRange.error) ||
		(!indicatorsQuery.data && indicatorsQuery.error) ||
		(!entriesQuery.data && entriesQuery.error) ||
		null;

	// The next moment something changes on its own: a waiting day available again, or midnight
	const wakeAt = Math.min(
		dateOfDayKey(addDays(today, 1)).getTime(),
		...items.flatMap((item) =>
			item.availableAt !== null ? [item.availableAt] : [],
		),
	);

	const onRefresh = async () => {
		setRefreshing(true);
		setNow(new Date());
		await queryClient.invalidateQueries();
		setRefreshing(false);
	};

	const retry = () => {
		programs.refetch();
		sessionsRange.refetch();
		indicatorsQuery.refetch();
		entriesQuery.refetch();
		pathwaysQuery.refetch();
	};

	// The tab's stack passes the tab's focus on to this screen: coming back to the tab, or back from a
	// screen pushed over the tabs, both refresh it. (useFocusEffect listens to the same event, but needs
	// a memoised callback.)
	useEffect(
		() => navigation.addListener("focus", () => setNow(new Date())),
		[navigation],
	);

	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			if (state === "active") setNow(new Date());
		});
		return () => subscription.remove();
	}, []);

	useEffect(() => {
		const timer = setTimeout(
			() => setNow(new Date()),
			Math.max(1000, wakeAt - Date.now() + 500),
		);
		return () => clearTimeout(timer);
	}, [wakeAt]);

	return (
		// The native tab bar leaves room for itself at the bottom
		<Screen
			edges={[]}
			contentContainerClassName="gap-6"
			refreshControl={
				<RefreshControl
					refreshing={refreshing}
					onRefresh={onRefresh}
					tintColor={colors.mutedForeground}
					colors={[colors.mutedForeground]}
				/>
			}
		>
			<View>
				{profile.data?.first_name ? (
					<Text className="text-sm text-muted">
						Bonjour {profile.data.first_name}
					</Text>
				) : null}
				<Text className="text-3xl font-bold capitalize tracking-tight">
					{format(now, "EEEE d MMMM", { locale: fr })}
				</Text>
			</View>

			<TodayCard
				now={now}
				today={today}
				items={items}
				activeProgramDayIds={(activeProgram?.program_days ?? []).map(
					(day) => day.id,
				)}
				ring={ring}
				nextDay={nextDay}
				journal={journal}
				pinned={pinned}
				pinnedValue={(indicator) =>
					index.get(indicator.id, entryDateFor(indicator, today))
				}
				streak={currentStreak}
				activeDays30={activeDayCount(statuses, today, 30)}
				isLoading={isLoading}
				error={error}
				onRetry={retry}
			/>

			{!isLoading &&
				!error &&
				followed.map((item) => (
					<ProposalBanner key={item.pathway.id} item={item} />
				))}

			{!isLoading && !error && pathwaysQuery.data && (
				<PathwaySummary main={followed[0] ?? null} tracks={followed.slice(1)} />
			)}

			<TimerHomeEntry />

			<View className="gap-3">
				<Text className="text-xl font-bold">Progression</Text>

				{!isLoading && !error && (
					<>
						<DayStrip statuses={statuses} today={today} />
						<WeeklyBars
							weeks={weeklyActiveDays(statuses, today, WEEKS_SHOWN)}
						/>
					</>
				)}

				{comparisons.length > 0 && (
					<View className="gap-3 rounded-2xl bg-surface p-4">
						<Text className="text-sm font-medium text-muted">
							Depuis le début
						</Text>
						{comparisons.map((row) => (
							<StartComparisonRow
								key={row.indicator.id}
								indicator={row.indicator}
								comparison={row.comparison}
							/>
						))}
					</View>
				)}

				<View className="flex-row gap-3">
					<View className="flex-1 justify-between gap-2 rounded-2xl bg-surface p-3">
						<View className="flex-row items-center gap-1">
							<Flame size={15} color={colors.mutedForeground} />
							<Text className="text-xs text-muted">Séances</Text>
						</View>
						<Text className="text-2xl font-bold">
							{sessionsCount.data ?? "–"}
						</Text>
					</View>

					<Pressable
						onPress={() => router.push("/trophies")}
						accessibilityRole="button"
						accessibilityLabel={`Trophées : ${achievedTrophies} sur ${trophies.length}`}
						className="flex-1 justify-between gap-2 rounded-2xl bg-surface p-3 active:opacity-70"
					>
						<View className="flex-row items-center gap-1">
							<Trophy size={15} color={colors.mutedForeground} />
							<Text className="text-xs text-muted">Trophées</Text>
						</View>
						<View className="flex-row items-center gap-2">
							<ProgressRing
								value={
									trophies.length > 0 ? achievedTrophies / trophies.length : 0
								}
								size={26}
								strokeWidth={3.5}
							/>
							<Text className="text-lg font-bold">
								{trophiesQuery.data
									? `${achievedTrophies}/${trophies.length}`
									: "–"}
							</Text>
						</View>
					</Pressable>

					<View className="flex-1 justify-between gap-2 rounded-2xl bg-surface p-3">
						<View className="flex-row items-center gap-1">
							<Gauge size={15} color={colors.mutedForeground} />
							<Text className="text-xs text-muted">Poids</Text>
						</View>
						<Text className="text-2xl font-bold">
							{weight ? formatNumber(weight) : "–"}
							{weight ? <Text className="text-sm text-muted"> kg</Text> : null}
						</Text>
					</View>
				</View>
			</View>
		</Screen>
	);
}
