import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import * as Haptics from "expo-haptics";
import { Stack, useRouter } from "expo-router";
import { Settings } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, View } from "react-native";

import {
	CalmCard,
	DoneLine,
	LaterList,
	NowCard,
	OtherList,
	type TaskContext,
} from "@/components/home-now";
import { HomePosition } from "@/components/home-position";
import { HomeRow, HomeSection, RowMark } from "@/components/home-section";
import { HomeSkeleton } from "@/components/home-skeleton";
import { DueReminderRow } from "@/components/pathway-reminders";
import { ProposalRow, proposalText } from "@/components/pathway-summary";
import { Screen } from "@/components/screen";
import { StartPathway } from "@/components/start-pathway";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { estimatedMinutes } from "@/lib/dashboard/duration";
import { isWatchProposal } from "@/lib/dashboard/registry";
import { useHomeData, useNow, useWakeUp } from "@/lib/dashboard/use-home-data";
import { errorMessage } from "@/lib/errors";
import {
	homeDay,
	isEmptyHome,
	nextAvailable,
	programPosition,
	sharedNames,
	shownPathway,
	type HomeTask,
} from "@/lib/pathway/home";
import { dueReminders } from "@/lib/pathway/reminders";
import { activeProgramOf } from "@/lib/program/rotation";
import { useProfile } from "@/lib/queries/profile";
import { useProgramDays } from "@/lib/queries/programs";
import { useStartSession } from "@/lib/session/use-start-session";
import { useThemeColors } from "@/lib/theme";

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
				subtitle="Tes séances et leurs exercices : tu verras ici quoi faire chaque jour."
				accessibilityLabel="Écris ton programme : tes séances et leurs exercices"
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

// « Aujourd’hui » answers one question: where am I, and what do I do now? The position in the program,
// the watch rules that hold, one card with the only filled button, then the rest of the day as a light
// list. Everything else is one level down, in « Vue détaillée ».
export default function Home() {
	const router = useRouter();
	const queryClient = useQueryClient();
	const colors = useThemeColors();
	const startSession = useStartSession();
	const profile = useProfile();
	const { now, refresh } = useNow();
	const home = useHomeData(now);
	const [refreshing, setRefreshing] = useState(false);
	// Whether the day was over at the last render: the haptic is for the moment it becomes so
	const wasComplete = useRef<boolean | null>(null);

	const shown = shownPathway(home.followed);
	const isNotStarted = shown?.overview.state.status === "not_started";
	const activeProgram = activeProgramOf(
		home.programs,
		profile.data?.active_program_id ?? null,
	);
	const day = homeDay({
		now,
		days: home.days,
		items: home.items,
		activeProgramId: activeProgram?.id ?? null,
		sessions: home.sessions,
		journal: home.journal,
		isNotStarted,
	});

	// Every day that can be listed, so that the durations are read once and not again after each session
	const listedDays = useProgramDays(home.days.map((item) => item.id));
	const programDays = home.programs.flatMap((program) => program.program_days);
	const context: TaskContext = {
		now,
		shared: sharedNames(day),
		minutesOf: (dayId) =>
			estimatedMinutes(
				listedDays.data?.find((item) => item.id === dayId)?.slots ?? [],
			),
		exercisesOf: (dayId) =>
			programDays.find((item) => item.id === dayId)?.slots?.[0]?.count ?? 0,
	};

	const isEmpty = isEmptyHome({
		programs: home.programs,
		sessionCount: home.sessions.length,
		indicatorCount: home.indicators.length,
		pathwayCount: home.followed.length,
	});
	const isReady = !home.isLoading && !home.error;
	const next = nextAvailable(day);

	const open = (task: HomeTask) => {
		if (task.kind === "journal") router.push("/journal");
		else if (task.kind === "day") {
			startSession.start({ id: task.item.dayId, name: task.item.name });
		} else if (task.kind === "next") {
			startSession.start({ id: task.day.id, name: task.day.name });
		} else {
			// Straight back to where the session is done, not to its summary
			const mode = programDays.find(
				(item) => item.id === task.dayId,
			)?.execution_mode;
			if (task.dayId === null || mode === undefined) {
				router.push(`/session/${task.sessionId}`);
			} else {
				router.push({
					pathname:
						mode === "quick"
							? "/(protected)/quick-session"
							: "/(protected)/guided-session",
					params: { sessionId: task.sessionId },
				});
			}
		}
	};

	const onRefresh = async () => {
		setRefreshing(true);
		refresh();
		await queryClient.invalidateQueries();
		setRefreshing(false);
	};

	useWakeUp(
		now,
		home.items.flatMap((item) =>
			item.availableAt !== null ? [item.availableAt] : [],
		),
		refresh,
	);

	useEffect(() => {
		if (!isReady) return;
		if (wasComplete.current === false && day.isComplete) {
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		}
		wasComplete.current = day.isComplete;
	}, [isReady, day.isComplete]);

	// A watch rule that holds comes before anything else; the other proposals after the day
	const proposals = home.followed.flatMap((item) => {
		const text = proposalText(item);
		return text ? [{ item, text }] : [];
	});
	const alerts = proposals.filter(({ item }) =>
		isWatchProposal(item.overview.proposal),
	);
	const reminders = home.followed.flatMap((item) =>
		dueReminders(
			item.pathway.reminders,
			item.overview.state.startedOn,
			home.today,
		).map((state) => ({ item, state })),
	);
	const list = {
		context,
		isDisabled: startSession.isPending,
		onPress: open,
	};

	let content;
	if (home.isLoading) {
		content = <HomeSkeleton />;
	} else if (home.error) {
		content = (
			<View className="items-center gap-4 rounded-card bg-surface p-6">
				<Text className="text-center text-muted">
					{errorMessage(home.error, "Impossible de charger la journée.")}
				</Text>
				<Button variant="secondary" onPress={home.retry}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	} else if (isEmpty) {
		content = <FirstSteps />;
	} else {
		content = (
			<>
				{alerts.map(({ item, text }) => (
					<ProposalRow key={item.pathway.id} item={item} text={text} />
				))}
				{day.now ? (
					<NowCard
						task={day.now}
						context={context}
						isPending={startSession.isPending}
						onPress={() => day.now && open(day.now)}
					/>
				) : isNotStarted && shown ? (
					<StartPathway pathway={shown.pathway} today={home.today} />
				) : (
					<CalmCard
						state={day.isComplete ? "complete" : next ? "waiting" : "free"}
						next={next}
						now={now}
					/>
				)}
				{proposals
					.filter((proposal) => !alerts.includes(proposal))
					.map(({ item, text }) => (
						<ProposalRow key={item.pathway.id} item={item} text={text} />
					))}
				{reminders.length > 0 && (
					<View>
						{reminders.map(({ item, state }) => (
							<DueReminderRow
								key={state.reminder.id}
								state={state}
								today={home.today}
								pathwayName={item === shown ? undefined : item.pathway.name}
							/>
						))}
					</View>
				)}
				<LaterList tasks={day.later} {...list} />
				<DoneLine done={day.done} />
				<OtherList tasks={day.others} {...list} />
				<Button
					variant="ghost"
					size="sm"
					onPress={() => router.push("/details")}
					accessibilityHint="Ton avancement, ta régularité, tes records et le bilan à copier"
				>
					<Button.Label>Vue détaillée</Button.Label>
				</Button>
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
				<HomePosition
					date={dateTitle(now)}
					position={
						isReady && shown
							? programPosition(shown.pathway.stages, shown.overview.state)
							: null
					}
				/>
				{content}
			</Screen>
		</>
	);
}
