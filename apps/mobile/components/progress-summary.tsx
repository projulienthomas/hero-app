import { Skeleton } from "heroui-native";
import { useRouter, useSegments } from "expo-router";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { Fold, LinkRow } from "@/components/fold-row";
import { SectionLabel } from "@/components/home-section";
import {
	MilestoneList,
	RecordList,
	RegularityLines,
} from "@/components/motivation";
import { ProgressAnswer } from "@/components/progress-answer";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { WeekSummaryCard } from "@/components/week-summary-card";
import { WeeklyBars } from "@/components/weekly-bars";
import { errorMessage } from "@/lib/errors";
import { addDays, dayKeyOf } from "@/lib/journal/dates";
import { formatNumber } from "@/lib/journal/values";
import { followedIndicators } from "@/lib/motivation/better";
import { milestones } from "@/lib/motivation/milestones";
import {
	movementsImproved,
	personalRecords,
	showsTrophies,
} from "@/lib/motivation/records";
import {
	REGULARITY_WINDOW,
	regularity,
	watchHolds,
	withProgramStart,
} from "@/lib/motivation/regularity";
import { plural } from "@/lib/pathway/explain";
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
import { useLastSession } from "@/lib/queries/sessions";
import { useTrophies } from "@/lib/queries/trophies";
import { cn } from "@/lib/utils";

// Weekly bars look back a year at most, as the home screen does
const HISTORY_DAYS = PATHWAY_HISTORY_DAYS;
const WEEKS_SHOWN = 8;
// The most recent records listed
const RECORDS_SHOWN = 10;

// One figure of the last 30 days: the number, then what it counts
function Figure(props: { value: number | null; label: string }) {
	const { fontScale } = useWindowDimensions();
	const stacked = fontScale >= 1.4;
	return (
		<View
			className={cn(
				"rounded-card bg-surface p-4",
				stacked ? "flex-row items-center gap-3" : "flex-1 gap-1",
			)}
			accessible
			accessibilityLabel={`${props.value ?? "–"} ${props.label}`}
		>
			<Text className="text-2xl font-semibold">{props.value ?? "–"}</Text>
			<Text className={cn("text-sm text-muted", stacked && "flex-1")}>
				{props.label}
			</Text>
		</View>
	);
}

// The shape of the screen while its first load runs: the answer, the three figures, the rows
function ProgressSkeleton() {
	return (
		<View
			className="gap-6"
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel="Chargement de tes progrès"
		>
			<Skeleton variant="pulse" className="h-56 rounded-card bg-surface" />
			<View className="flex-row gap-3">
				{[0, 1, 2].map((index) => (
					<Skeleton
						key={index}
						variant="pulse"
						className="h-24 flex-1 rounded-card bg-surface"
					/>
				))}
			</View>
			<Skeleton variant="pulse" className="h-56 rounded-card bg-surface" />
		</View>
	);
}

// Progrès, a screen over the tabs or a tab: « Est-ce que ça va mieux ? » answered first
// (components/progress-answer.tsx), three figures of the last 30 days, then the ways into the detail:
// the screens to open, and what unfolds in place (regularity, records, stages passed, the week's
// summary to share).
export function ProgressSummary() {
	const router = useRouter();
	// A tab leaves its insets to the tab bar. Read once: the segments are those of the screen in front,
	// and change when another one opens over this one.
	const segments = useSegments();
	const [isTab] = useState(() =>
		segments.some((segment) => segment === "(tabs)"),
	);
	const { fontScale } = useWindowDimensions();
	const today = dayKeyOf(new Date());
	const since = addDays(today, -(HISTORY_DAYS - 1));

	// The pathways, the journal, the year's sessions and the programs: shared with the home screen
	const data = usePathwayData(today);
	const trophiesQuery = useTrophies();
	const lastSession = useLastSession();
	const goals = useGoals();
	const recordRows = useRecordRows();

	const facts = sessionFacts(data.sessions.data ?? []);
	const allIndicators = data.indicators.data ?? [];
	const entries = data.entries.data ?? [];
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

	const monthStart = addDays(today, -(REGULARITY_WINDOW - 1));
	const sessionsDone = facts.filter(
		(session) => session.done && session.day >= monthStart,
	).length;
	const trophies = trophiesQuery.data ?? [];
	// The strength trophies only once the user did a movement that has some
	const withTrophies = showsTrophies(trophies, recordRows.data ?? []);
	const achievedTrophies = trophies.filter((t) => t.achieved).length;
	const weight = lastSession.data?.body_weight ?? null;

	return (
		// In a tab, the native tab bar leaves room for itself at the bottom
		<Screen
			edges={isTab ? [] : undefined}
			contentContainerClassName="gap-6"
			state={{
				error:
					data.error &&
					errorMessage(data.error, "Impossible de charger ta progression."),
				onRetry: data.refetch,
			}}
		>
			{data.isLoading ? (
				<ProgressSkeleton />
			) : (
				<>
					<ProgressAnswer
						followed={followedIndicators(allIndicators, entries, today)}
						entries={entries}
						today={today}
						isWatching={regular.watch}
					/>

					<View className="gap-2">
						<SectionLabel label="Ces 30 derniers jours" />
						<View className={cn("gap-3", fontScale < 1.4 && "flex-row")}>
							<Figure
								value={sessionsDone}
								label={
									sessionsDone > 1 ? "séances terminées" : "séance terminée"
								}
							/>
							<Figure
								value={regular.activeDays}
								label={regular.activeDays > 1 ? "jours notés" : "jour noté"}
							/>
							<Figure
								value={
									recordRows.data
										? movementsImproved(
												recordRows.data,
												today,
												REGULARITY_WINDOW,
											)
										: null
								}
								label="exercices en progrès"
							/>
						</View>
					</View>

					<View className="gap-2">
						<SectionLabel label="Pour regarder de plus près" />
						<View className="rounded-card bg-surface px-4">
							<LinkRow
								title="Mes séances"
								isFirst
								onPress={() => router.push("/sessions")}
							/>
							<LinkRow
								title="Courbes de ce que je note"
								onPress={() => router.push("/journal-charts")}
							/>
							<LinkRow
								title="Exercice par exercice"
								onPress={() => router.push("/stats")}
							/>
							<LinkRow
								title="Jour par jour"
								onPress={() => router.push("/days")}
							/>
							{withTrophies && (
								<LinkRow
									title="Trophées"
									summary={`${achievedTrophies} sur ${trophies.length}`}
									onPress={() => router.push("/trophies")}
								/>
							)}
						</View>
					</View>

					<View className="rounded-card bg-surface px-4">
						<Fold
							title="Régularité"
							summary={`${plural(regular.activeDays, "jour noté", "jours notés")} sur ${REGULARITY_WINDOW}`}
							isFirst
						>
							<View className="gap-4">
								{/* No run of days in a row: a day without a note is not a day missed */}
								<RegularityLines
									regularity={{ ...regular, dayStreak: 0, weekStreak: 0 }}
								/>
								<WeeklyBars
									weeks={weeklyActiveDays(statuses, today, WEEKS_SHOWN)}
								/>
								{weight ? (
									<Text className="text-sm text-muted">
										Poids à la dernière séance : {formatNumber(weight)} kg
									</Text>
								) : null}
							</View>
						</Fold>
						{records.length > 0 && (
							<Fold
								title="Records"
								summary={`Dernier : ${records[0].movementName}`}
							>
								<RecordList records={records} />
							</Fold>
						)}
						{passed.length > 0 && (
							<Fold
								title="Étapes et objectifs atteints"
								summary={String(passed.length)}
							>
								<MilestoneList milestones={passed} />
							</Fold>
						)}
						<Fold title="Partager ma semaine">
							<WeekSummaryCard />
						</Fold>
					</View>

					<View className="rounded-card bg-surface px-4">
						<LinkRow
							title="Exporter mes données"
							isFirst
							onPress={() => router.push("/export")}
						/>
						<LinkRow
							title="Réglages"
							onPress={() => router.push("/settings")}
						/>
					</View>
				</>
			)}
		</Screen>
	);
}
