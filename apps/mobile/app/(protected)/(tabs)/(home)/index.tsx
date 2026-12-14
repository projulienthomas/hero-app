import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { Stack, useNavigation, useRouter } from "expo-router";
import { Button } from "heroui-native";
import { Settings } from "lucide-react-native";
import { useEffect, useState } from "react";
import {
	ActivityIndicator,
	AppState,
	Pressable,
	RefreshControl,
	View,
} from "react-native";

import { CopyForClaude } from "@/components/copy-for-claude";
import { HomeLayoutSheet } from "@/components/home-layout-sheet";
import { HomeRow, HomeSection, RowMark } from "@/components/home-section";
import {
	WIDGET_COMPONENTS,
	type HomeWidgetData,
} from "@/components/home-widgets";
import { Screen } from "@/components/screen";
import type { Starter } from "@/components/today-card";
import { Text } from "@/components/ui/text";
import { RECENT_DAYS, resolveDashboard } from "@/lib/dashboard/registry";
import { errorMessage } from "@/lib/errors";
import { addDays, dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import {
	activeIndicators,
	askedIndicators,
	pinnedIndicators,
	routineIndicators,
} from "@/lib/journal/indicators";
import { journalProgress } from "@/lib/journal/values";
import { milestones, recentMilestones } from "@/lib/motivation/milestones";
import { personalRecords, recentRecords } from "@/lib/motivation/records";
import {
	regularity,
	watchHolds,
	withProgramStart,
} from "@/lib/motivation/regularity";
import { dueToday } from "@/lib/pathway/cadence";
import { homePlan, isEmptyHome } from "@/lib/pathway/home";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import {
	currentPathways,
	overviewOf,
	stageLinks,
} from "@/lib/pathway/overview";
import { dayStatuses } from "@/lib/pathway/streaks";
import { activeProgramOf } from "@/lib/program/rotation";
import { useHomeLayout } from "@/lib/queries/home-layout";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import { useGoals } from "@/lib/queries/plans";
import {
	PATHWAY_HISTORY_DAYS,
	usePathways,
	usePerformances,
	useSnoozes,
} from "@/lib/queries/pathways";
import { useProfile } from "@/lib/queries/profile";
import { usePrograms } from "@/lib/queries/programs";
import { useRecordRows } from "@/lib/queries/records";
import { useSessionsRange } from "@/lib/queries/sessions";
import { useStartSession } from "@/lib/session/use-start-session";
import { useThemeColors } from "@/lib/theme";

// Streaks look back a year at most (the pathway screens read the same range)
const HISTORY_DAYS = PATHWAY_HISTORY_DAYS;

/** « Lundi 7 décembre »: only the first letter is a capital */
function dateTitle(date: Date): string {
	const text = format(date, "EEEE d MMMM", { locale: fr });
	return text.charAt(0).toUpperCase() + text.slice(1);
}

// What a brand-new account can do first, instead of empty sections
function FirstSteps() {
	const router = useRouter();
	return (
		<HomeSection label="Pour commencer">
			<HomeRow
				isFirst
				mark={<RowMark state="next" />}
				title="Écris ton programme"
				subtitle="Tes jours d’entraînement et leurs exercices : l’accueil te proposera la séance du jour."
				accessibilityLabel="Écris ton programme : tes jours d’entraînement et leurs exercices"
				action={
					<Button size="sm" onPress={() => router.push("/program")}>
						<Button.Label>Ouvrir</Button.Label>
					</Button>
				}
			/>
			<HomeRow
				isFirst={false}
				mark={<RowMark state="todo" />}
				title="Tiens un journal"
				subtitle="Note chaque jour ce que tu choisis de suivre."
				accessibilityLabel="Tiens un journal : note chaque jour ce que tu choisis de suivre"
				action={
					<Button
						size="sm"
						variant="secondary"
						onPress={() => router.push("/indicator-edit/new")}
					>
						<Button.Label>Créer</Button.Label>
					</Button>
				}
			/>
		</HomeSection>
	);
}

// « Aujourd’hui », the home screen as widgets (lib/dashboard/registry.ts): a watch rule that holds on top, then the one
// thing to do now (the routines of the day, else the next session), then three other widgets at most,
// unless the user arranged them (« Personnaliser l’accueil »). « Copier pour Claude » at the foot.
export default function Home() {
	const router = useRouter();
	const navigation = useNavigation();
	const queryClient = useQueryClient();
	const colors = useThemeColors();
	const startSession = useStartSession();
	// The moment the screen computes from: refreshed on focus, when the app comes back, at midnight and
	// when a waiting day becomes available
	const [now, setNow] = useState(() => new Date());
	const today = dayKeyOf(now);
	const since = addDays(today, -(HISTORY_DAYS - 1));

	const profile = useProfile();
	const programs = usePrograms();
	const sessionsRange = useSessionsRange(since, today);
	const indicatorsQuery = useIndicators();
	// Every entry up to today: the Progression screen reads the same query to compare with the start
	const entriesQuery = useIndicatorEntries(null, today);
	const pathwaysQuery = usePathways();
	const performances = usePerformances(pathwaysQuery.data ?? []);
	const snoozes = useSnoozes();
	// The milestones and the records: their widgets show once they have something recent
	const goals = useGoals();
	const recordRows = useRecordRows();
	const layout = useHomeLayout();
	const [refreshing, setRefreshing] = useState(false);
	const [customizing, setCustomizing] = useState(false);

	const sessions = sessionsRange.data ?? [];
	const facts = sessionFacts(sessions);
	const pathways = pathwaysQuery.data ?? [];
	// A program day linked to stages is only due while one of them is current
	const links = stageLinks(pathways, today);
	const days = activeDays(programs.data ?? [], links.stageDays, links.states);
	const items = dueToday(days, facts, now);

	const allIndicators = indicatorsQuery.data ?? [];
	const indicators = activeIndicators(allIndicators);
	const entries = entriesQuery.data ?? [];

	// The profile's active program when it is not archived, else the oldest one not archived
	const activeProgram = activeProgramOf(
		programs.data ?? [],
		profile.data?.active_program_id ?? null,
	);
	const plan = homePlan({
		days,
		items,
		activeProgramId: activeProgram?.id ?? null,
		sessions,
		// A periodic indicator is noted when its day comes: never counted as missing here
		journal:
			routineIndicators(indicators).length > 0
				? journalProgress(
						askedIndicators(routineIndicators(indicators), today, {
							sessions: facts,
							entries,
						}),
						entries,
						today,
					)
				: null,
	});

	// The pathways: the main one first, the others as parallel tracks
	const journalData = {
		today,
		indicators: allIndicators,
		entries,
		sessions: facts,
		// Archived programs' days too, for the names and the sessions a criterion counts
		programDays: criteriaDays(programs.data ?? []),
		performances: performances.data ?? [],
	};
	const followed = currentPathways(pathways).map((pathway) => ({
		pathway,
		overview: overviewOf(pathway, journalData, snoozes.data ?? {}),
	}));
	const statuses = dayStatuses(since, today, facts, allIndicators, entries);

	const isEmpty = isEmptyHome({
		programs: programs.data ?? [],
		sessionCount: sessions.length,
		indicatorCount: indicators.length,
		pathwayCount: followed.length,
	});
	const data: HomeWidgetData = {
		now,
		today,
		plan,
		pathways: followed,
		pinned: pinnedIndicators(allIndicators),
		statuses,
		entries,
		regularity: regularity({
			today,
			days: withProgramStart(days, programs.data ?? []),
			sessions: facts,
			indicators: allIndicators,
			entries,
			statuses,
			watch: watchHolds(followed),
		}),
		milestones: recentMilestones(
			milestones(pathways, goals.data ?? []),
			today,
			RECENT_DAYS,
		),
		records: recentRecords(
			personalRecords(recordRows.data ?? []),
			today,
			RECENT_DAYS,
		),
	};
	const dashboard = resolveDashboard(data, layout.data);
	const widgets = [
		dashboard.alert,
		dashboard.primary,
		...dashboard.secondary,
	].filter((id) => id !== null);

	const starter: Starter = {
		pendingDayId: startSession.pendingDayId,
		start: (day) => startSession.start(day),
		resume: (sessionId) => router.push(`/session/${sessionId}`),
	};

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
		(!pathwaysQuery.data && pathwaysQuery.error) ||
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

	let content;
	if (isLoading) {
		content = (
			<View className="items-center rounded-2xl bg-surface p-8">
				<ActivityIndicator />
			</View>
		);
	} else if (error) {
		content = (
			<View className="items-center gap-4 rounded-2xl bg-surface p-6">
				<Text className="text-center text-muted">
					{errorMessage(error, "Impossible de charger la journée.")}
				</Text>
				<Button variant="secondary" onPress={retry}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	} else if (isEmpty) {
		content = <FirstSteps />;
	} else {
		content = (
			<>
				{widgets.map((id) => {
					const Widget = WIDGET_COMPONENTS[id];
					return <Widget key={id} data={data} starter={starter} />;
				})}
				<Button
					variant="ghost"
					size="sm"
					onPress={() => setCustomizing(true)}
					accessibilityHint="Choisis ce que l’accueil montre, et dans quel ordre"
				>
					<Button.Label>Personnaliser l’accueil</Button.Label>
				</Button>
				<CopyForClaude />
				<HomeLayoutSheet
					isOpen={customizing}
					onClose={() => setCustomizing(false)}
					ctx={data}
				/>
			</>
		);
	}

	return (
		<>
			{/* Réglages left the tab bar: a rare destination, behind the gear */}
			<Stack.Screen
				options={{
					headerRight: () => (
						<Pressable
							onPress={() => router.push("/settings")}
							accessibilityRole="button"
							accessibilityLabel="Réglages"
							hitSlop={8}
							className="items-center justify-center px-1 active:opacity-70"
						>
							<Settings color={colors.foreground} size={22} strokeWidth={2} />
						</Pressable>
					),
				}}
			/>
			{/* The native tab bar leaves room for itself at the bottom */}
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
					<Text className="text-3xl font-bold tracking-tight">
						{dateTitle(now)}
					</Text>
				</View>
				{content}
			</Screen>
		</>
	);
}
