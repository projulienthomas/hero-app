import { DashboardBackdrop } from "@/components/dashboard/surfaces";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LaterList } from "@/components/dashboard/day-tiles";
import { CalmCard, NowCard } from "@/components/dashboard/hero";
import { DashboardMetrics } from "@/components/dashboard/metrics";
import { DashboardHeader } from "@/components/dashboard/header";
import {
	AlertCard,
	DoneCard,
	GapCard,
	OtherwiseCard,
	type GapAnswer,
	type TaskContext,
} from "@/components/home-now";
import { HomeRow, HomeSection, RowMark } from "@/components/home-section";
import { HomeSkeleton } from "@/components/home-skeleton";
import { DueReminderRow } from "@/components/pathway-reminders";
import { ProposalRow, proposalText } from "@/components/pathway-summary";
import { Screen } from "@/components/screen";
import { StartPathway } from "@/components/start-pathway";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { isWatchProposal } from "@/lib/dashboard/registry";
import { useDayChoice } from "@/lib/dashboard/use-day-choice";
import { journalHref, useDayTasks } from "@/lib/dashboard/use-day-tasks";
import { useHomeData, useNow, useWakeUp } from "@/lib/dashboard/use-home-data";
import { errorMessage } from "@/lib/errors";
import { addDays } from "@/lib/journal/dates";
import {
	availableText,
	homeDay,
	isEmptyHome,
	nextAvailable,
	programPosition,
	sharedNames,
	shownPathway,
} from "@/lib/pathway/home";
import type { DayKey } from "@/lib/pathway/model";
import { dueReminders } from "@/lib/pathway/reminders";
import { activeProgramOf } from "@/lib/program/rotation";
import { useProfile } from "@/lib/queries/profile";
import { useThemeColors } from "@/lib/theme";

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

/** What the user is told once they answered about the days without a note */
const GAP_REPLY: Record<GapAnswer, string> = {
	break: "Tu reprends là où tu en étais. Rien à rattraper.",
	unnoted:
		"Très bien. Rien n’est ajouté à ta place : tu peux noter ces jours dans le journal si tu t’en souviens.",
	unknown: "Ces jours restent sans réponse. Tu reprends là où tu en étais.",
};

// « Aujourd’hui » answers one question: where am I, and what do I do now? The position in the program,
// then one card with the only filled button: the consigne of a watch rule that holds, the question about
// several days without a note, or the next thing to do. The rest of the day is a light list, and
// everything else is one level down.
export default function Home() {
	const router = useRouter();
	const queryClient = useQueryClient();
	const colors = useThemeColors();
	const insets = useSafeAreaInsets();
	const profile = useProfile();
	const { now, refresh } = useNow();
	const home = useHomeData(now);
	const tasks = useDayTasks(home, now);
	const { choice, update } = useDayChoice();
	const [refreshing, setRefreshing] = useState(false);
	// The answer given now about the days without a note, and the first of those days
	const [reply, setReply] = useState<{
		answer: GapAnswer;
		firstDay: DayKey;
	} | null>(null);
	// Whether the day was over at the last render: the haptic is for the moment it becomes so
	const wasComplete = useRef<boolean | null>(null);

	const shown = shownPathway(home.followed);
	const state = shown?.overview.state ?? null;
	const isNotStarted = state?.status === "not_started";
	const activeProgram = activeProgramOf(
		home.programs,
		profile.data?.active_program_id ?? null,
	);
	const day = homeDay({
		now,
		days: home.doableDays,
		items: home.items,
		activeProgramId: activeProgram?.id ?? null,
		sessions: home.sessions,
		journal: home.journal,
		isNotStarted,
	});
	const context: TaskContext = { ...tasks.context, shared: sharedNames(day) };

	const isEmpty = isEmptyHome({
		programs: home.programs,
		sessionCount: home.sessions.length,
		indicatorCount: home.indicators.length,
		pathwayCount: home.followed.length,
	});
	const isReady = !home.isLoading && !home.error;

	// A watch rule that holds comes before anything else; the other proposals after the day
	const proposals = home.followed.flatMap((item) => {
		const text = proposalText(item);
		return text ? [{ item, text }] : [];
	});
	const alerts = home.followed.flatMap((item) => {
		const proposal = item.overview.proposal;
		return proposal?.kind === "alert" || proposal?.kind === "retreat"
			? proposal.reasons.map((reason) => ({ item, reason }))
			: [];
	});
	const isAlert = alerts.length > 0;
	const gap = isNotStarted ? null : home.gap;
	const asksGap =
		!isAlert &&
		gap !== null &&
		choice !== undefined &&
		choice.gapSeen !== gap.lastDay &&
		day.now?.kind !== "resume";
	const isStopped =
		!isAlert &&
		!day.isComplete &&
		day.now?.kind !== "resume" &&
		choice?.stoppedOn === home.today;
	const reminders = home.followed.flatMap((item) =>
		dueReminders(
			item.pathway.reminders,
			item.overview.state.startedOn,
			home.today,
		).map((reminder) => ({ item, reminder })),
	);
	const next = nextAvailable(day);

	const answerGap = (answer: GapAnswer) => {
		if (!gap) return;
		setReply({ answer, firstDay: addDays(gap.lastDay, 1) });
		update({ gapSeen: gap.lastDay });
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

	// While a consigne stands, or before an answer, the task of the moment is one of the list
	const isHeld = isAlert || asksGap || isStopped;
	const list = {
		context,
		isDisabled: tasks.isPending,
		onPress: tasks.open,
	};
	// The rest of the day, at the foot of the main card; under a card that holds the day, on its own
	const tiles =
		!isHeld && day.later.length > 0 ? (
			<LaterList
				exercisesOf={tasks.exercisesOf}
				label="Ensuite aujourd’hui"
				tasks={day.later}
				embedded
				{...list}
			/>
		) : null;

	/** The one card of the moment */
	const mainCard = () => {
		if (isAlert) {
			return alerts.map(({ item, reason }) => (
				<AlertCard
					key={`${item.pathway.id}:${reason}`}
					reason={reason}
					onPress={() => router.push(`/stage/${item.overview.state.stageId}`)}
				/>
			));
		}
		if (asksGap) return <GapCard days={gap.days} onAnswer={answerGap} />;
		if (isStopped) {
			return (
				<CalmCard
					title="C’est tout pour aujourd’hui"
					detail="Tu reprendras au même endroit. Rien à rattraper."
					action={{
						label: "Reprendre ma journée",
						onPress: () => update({ stoppedOn: null }),
					}}
				/>
			);
		}
		// The main program waits to be started: before the day's tasks, which a parallel program can bring
		if (isNotStarted && shown && day.now?.kind !== "resume") {
			const waiting = day.now ? [day.now, ...day.later] : day.later;
			return (
				<>
					<StartPathway pathway={shown.pathway} today={home.today} />
					{waiting.length > 0 && (
						<LaterList
							exercisesOf={tasks.exercisesOf}
							label="Aujourd’hui"
							tasks={waiting}
							{...list}
						/>
					)}
				</>
			);
		}
		if (day.now) {
			const task = day.now;
			return (
				<NowCard
					task={task}
					context={context}
					isPending={tasks.isPending}
					onPress={() => tasks.open(task)}
				>
					{tiles}
				</NowCard>
			);
		}
		if (day.isComplete) {
			return <CalmCard title="C’est fini pour aujourd’hui" isDone />;
		}
		if (next) {
			return (
				<CalmCard
					title="Rien à faire pour l’instant"
					detail={
						next.kind === "session"
							? `Prochaine séance ${availableText(next.at, now)}`
							: "Il reste le point du soir"
					}
				>
					{tiles}
				</CalmCard>
			);
		}
		return <CalmCard title="Rien de prévu aujourd’hui">{tiles}</CalmCard>;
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
				{reply && !asksGap && (
					<View className="gap-1 px-1">
						<Text className="text-base">{GAP_REPLY[reply.answer]}</Text>
						{reply.answer !== "unknown" && (
							<Button
								variant="ghost"
								size="sm"
								className="-ml-3 self-start"
								onPress={() =>
									reply.answer === "unnoted"
										? router.push({
												pathname: "/journal",
												params: { day: reply.firstDay },
											})
										: state?.stageId && router.push(`/stage/${state.stageId}`)
								}
							>
								<Button.Label>
									{reply.answer === "unnoted"
										? "Noter ces jours"
										: "Voir les consignes de reprise"}
								</Button.Label>
							</Button>
						)}
					</View>
				)}
				{mainCard()}
				{proposals
					.filter(({ item }) => !isWatchProposal(item.overview.proposal))
					.map(({ item, text }) => (
						<ProposalRow key={item.pathway.id} item={item} text={text} />
					))}
				{!isHeld && <DashboardMetrics home={home} />}
				{isHeld && (
					<LaterList
						exercisesOf={tasks.exercisesOf}
						label="Prévu aujourd’hui"
						tasks={day.now ? [day.now, ...day.later] : day.later}
						{...list}
					/>
				)}
				{reminders.length > 0 && (
					<View>
						{reminders.map(({ item, reminder }) => (
							<DueReminderRow
								key={reminder.reminder.id}
								state={reminder}
								today={home.today}
								pathwayName={item === shown ? undefined : item.pathway.name}
							/>
						))}
					</View>
				)}
				<DoneCard
					done={day.done}
					onPress={(item) =>
						item.kind === "session"
							? router.push(`/session/${item.sessionId}`)
							: router.push(journalHref(item.moment))
					}
				/>
				<OtherwiseCard
					tasks={day.others}
					{...list}
					onShort={
						isHeld || day.isComplete || isNotStarted || tasks.short.length === 0
							? null
							: () => router.push("/short-day")
					}
					onHardDay={
						isHeld || day.isComplete || isNotStarted
							? null
							: () => router.push("/hard-day")
					}
				/>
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
		// The native tab bar leaves room for itself at the bottom
		<Screen
			backdrop={<DashboardBackdrop />}
			edges={[]}
			contentContainerClassName="gap-5 pt-2"
			// No native header here: the content scrolls under the status bar's room, not under the clock
			header={<View style={{ height: insets.top }} />}
			refreshControl={
				<RefreshControl
					refreshing={refreshing}
					onRefresh={onRefresh}
					tintColor={colors.mutedForeground}
					colors={[colors.mutedForeground]}
				/>
			}
		>
			<DashboardHeader
				now={now}
				isLoading={home.isLoading}
				position={
					isReady && shown
						? programPosition(shown.pathway.stages, shown.overview.state)
						: null
				}
				upcomingProgram={
					isReady && isNotStarted && shown ? shown.pathway.name : null
				}
			/>
			{content}
		</Screen>
	);
}
