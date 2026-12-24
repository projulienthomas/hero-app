import * as Haptics from "expo-haptics";
import {
	Stack,
	useFocusEffect,
	useLocalSearchParams,
	useRouter,
} from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, RefreshControl, View } from "react-native";

import { Chip } from "@/components/chip";
import { JournalAlert, JournalAlertList } from "@/components/journal-alert";
import { JournalDayBar } from "@/components/journal-day-bar";
import { JournalDetails } from "@/components/journal-details";
import { JournalEnd } from "@/components/journal-end";
import { JournalLinks } from "@/components/journal-links";
import {
	JournalQuestion,
	JournalQuestionSkeleton,
} from "@/components/journal-question";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf, isDayKey } from "@/lib/journal/dates";
import { INDICATOR_TEMPLATES, type Indicator } from "@/lib/journal/indicators";
import {
	EVENING_FROM,
	nextQuestion,
	openingSection,
	unanswered,
	type JournalMoment,
	type JournalSection,
} from "@/lib/journal/questions";
import { useJournalDay, type RawValue } from "@/lib/journal/use-journal-day";
import { useSkippedQuestions } from "@/lib/journal/use-skipped-questions";
import { useWatchAlerts } from "@/lib/journal/use-watch-alerts";

// How long the answer chosen shows before the next question: enough to see it, and to absorb a double
// tap that would answer the next one
const ANSWER_SHOWN_MS = 250;

// The question shown: one in particular, or the next one open after another (null: from the start)
type Cursor = { at: string } | { after: string | null };

const SCOPES = {
	day: null,
	morning: "Matin",
	evening: "Soir",
	checks: "De temps en temps",
} as const satisfies Record<JournalSection, string | null>;

// The local calendar day and the hour, read when the screen comes to the front rather than at each
// render: neither changes under a question being answered. The journal never reads a UTC date.
const readNow = () => {
	const date = new Date();
	return { day: dayKeyOf(date), hour: date.getHours() };
};

// The journal (ADR-0003), one question at a time: only what the moment asks (the morning, then in the
// evening what follows the day's sessions; the whole day for a past one), its weekly questions last. One
// tap answers, each value is saved as soon as it is given, then comes a clear end. A watch rule that
// starts to hold shows at once, in place of the next question. The optional details and the checks wait
// on the end screen, never counted. « Tout voir » (journal-all.tsx) is the whole list. `day`
// ('yyyy-MM-dd') and `moment` (morning, evening) choose what it opens on.
export default function Journal() {
	const params = useLocalSearchParams<{ day?: string; moment?: string }>();
	// Opened again on another day or moment (a reminder) while already on screen: start from there
	return (
		<JournalMomentScreen
			key={`${params.day}|${params.moment}`}
			day={params.day}
			moment={params.moment}
		/>
	);
}

function JournalMomentScreen(props: { day?: string; moment?: string }) {
	const router = useRouter();
	const [now, setNow] = useState(readNow);
	const today = now.day;
	const [pickedDay, setPickedDay] = useState<string | null>(() =>
		props.day && isDayKey(props.day) ? props.day : null,
	);
	// The moment asked by the screen that opened the journal
	const [askedMoment, setAskedMoment] = useState(props.moment);
	const day = pickedDay !== null && pickedDay < today ? pickedDay : today;
	const isToday = day === today;
	// What the day opened on; null until its questions are read
	const [main, setMain] = useState<JournalMoment | null>(null);
	// The checks, asked from the end screen
	const [extra, setExtra] = useState<"checks" | null>(null);
	const [cursor, setCursor] = useState<Cursor>({ after: null });
	// The watch rules already read, or that held before anything was answered here
	const [readAlerts, setReadAlerts] = useState<string[] | null>(null);
	const [hasSaved, setHasSaved] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const journal = useJournalDay(day);
	const skipped = useSkippedQuestions(today);
	const alerts = useWatchAlerts(today);
	const { asked } = journal;

	const left = (list: Indicator[]) => unanswered(list, journal.entries, day);
	const openOf = (list: Indicator[]) =>
		left(list).filter((indicator) => !skipped.has(indicator.id, day));

	const isRead = !journal.isLoading && !skipped.isLoading;
	if (isRead && main === null) {
		setMain(
			isToday &&
				asked.isDivided &&
				(askedMoment === "morning" || askedMoment === "evening")
				? askedMoment
				: openingSection(
						asked.isDivided,
						{
							morning: openOf(asked.morning).length,
							evening: openOf(asked.evening).length,
						},
						isToday,
						now.hour,
					),
		);
	}
	const isLoading = !isRead || main === null;
	if (alerts && readAlerts === null) {
		setReadAlerts(hasSaved ? [] : alerts.map((alert) => alert.id));
	}

	const section: JournalSection = extra ?? main ?? "day";
	const questions = asked[section];
	const current =
		("at" in cursor
			? questions.find((indicator) => indicator.id === cursor.at)
			: null) ??
		nextQuestion(
			questions,
			openOf(questions),
			"after" in cursor ? cursor.after : null,
		);
	const newAlert =
		alerts && readAlerts
			? alerts.find((alert) => !readAlerts.includes(alert.id))
			: undefined;
	const isOver = !isLoading && current === null && !newAlert;
	const hasMoved = "at" in cursor || cursor.after !== null;

	const stopTimer = () => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
	};

	const moveTo = (next: Cursor) => {
		stopTimer();
		setCursor(next);
	};

	// From the first open question of what the day opens on
	const restart = () => {
		setMain(null);
		setExtra(null);
		moveTo({ after: null });
	};

	const goToDay = (target: string) => {
		setPickedDay(target);
		restart();
	};

	const start = (target: JournalSection) => {
		skipped.remove(
			asked[target].map((indicator) => indicator.id),
			day,
		);
		if (target === "checks") setExtra(target);
		else {
			setMain(target);
			setExtra(null);
		}
		moveTo({ after: null });
	};

	const save = (indicator: Indicator, raw: RawValue) => {
		setHasSaved(true);
		return journal.save(indicator, raw);
	};

	// The first answer that could not be saved, other than the question shown (which says it itself)
	const failed = (["day", "checks"] as const)
		.flatMap((name) => asked[name].map((indicator) => ({ name, indicator })))
		.find(
			(item) =>
				item.indicator.id !== current?.id && journal.errorOf(item.indicator),
		);

	// Coming back to the journal: the first open question, or the end
	useFocusEffect(
		useCallback(() => {
			setNow(readNow());
			restart();
			return stopTimer;
		}, []),
	);

	// Left open, the app comes back to another day, or in the evening after the morning
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			if (state !== "active") return;
			const next = readNow();
			const isEvening = (hour: number) => hour >= EVENING_FROM;
			if (
				next.day === now.day &&
				isEvening(next.hour) === isEvening(now.hour)
			) {
				return;
			}
			setNow(next);
			// Asked for hours ago: the hour decides now
			setAskedMoment(undefined);
			restart();
		});
		return () => subscription.remove();
	}, [now]);

	// The last answer of a run of questions: the end is felt, not only seen
	useEffect(() => {
		if (isOver && hasMoved) {
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		}
	}, [isOver]);

	const refreshControl = (
		<RefreshControl
			refreshing={journal.refreshing}
			onRefresh={journal.refresh}
		/>
	);

	// The journal is read from the server: without it, nothing to show and nothing to overwrite
	const loadError =
		(!journal.indicatorsQuery.data && journal.indicatorsQuery.error) ||
		(!journal.entriesQuery.data && journal.entriesQuery.error);
	if (loadError) {
		return (
			<Screen
				refreshControl={refreshControl}
				state={{
					error: errorMessage(loadError, "Impossible de charger le journal."),
					onRetry: journal.refresh,
				}}
			/>
		);
	}

	if (journal.indicatorsQuery.data && journal.indicators.length === 0) {
		return (
			<Screen
				contentContainerClassName="flex-grow justify-center gap-6 p-6"
				refreshControl={refreshControl}
			>
				<View className="gap-2">
					<Text className="text-center text-xl font-semibold">
						Que veux-tu noter ?
					</Text>
					<Text className="text-center text-muted">
						Choisis une première question. Le journal te la posera chaque jour.
					</Text>
				</View>
				<View className="flex-row flex-wrap justify-center gap-2">
					{INDICATOR_TEMPLATES.map((template) => (
						<Chip
							key={template.name}
							label={template.name}
							isSelected={false}
							onPress={() =>
								router.push({
									pathname: "/indicator-edit/[id]",
									params: { id: "new", template: template.name },
								})
							}
						/>
					))}
				</View>
				<Button onPress={() => router.push("/indicator-edit/new")}>
					<Button.Label>Créer ma question</Button.Label>
				</Button>
				{journal.indicatorsQuery.data.length > 0 && <JournalLinks />}
			</Screen>
		);
	}

	const position = current
		? questions.findIndex((indicator) => indicator.id === current.id)
		: -1;
	const shown = main ?? "day";
	const shownSkipped = left(asked[shown]).length;
	const isThisWeek = journal.week.to >= today;

	return (
		<Screen
			keyboard
			contentContainerClassName="gap-5 pt-3"
			refreshControl={refreshControl}
			header={<JournalDayBar day={day} today={today} onChange={goToDay} />}
		>
			<Stack.Screen
				options={{
					headerTitle: "Journal",
					headerRight: () => (
						<Pressable
							onPress={() =>
								router.push({ pathname: "/journal-all", params: { day } })
							}
							accessibilityRole="button"
							accessibilityLabel="Tout voir"
							accessibilityHint="Affiche toutes les questions et tes réponses"
							className="min-h-11 justify-center px-2 active:opacity-70"
						>
							<Text
								className="text-base text-accent"
								maxFontSizeMultiplier={1.2}
							>
								Tout voir
							</Text>
						</Pressable>
					),
				}}
			/>

			{isLoading ? (
				<JournalQuestionSkeleton />
			) : newAlert ? (
				<JournalAlert
					key={newAlert.id}
					alert={newAlert}
					onRead={() => setReadAlerts([...(readAlerts ?? []), newAlert.id])}
				/>
			) : current ? (
				<JournalQuestion
					key={`${current.id}|${day}`}
					indicator={current}
					position={position + 1}
					total={questions.length}
					scope={
						current.cadence === "weekly"
							? isThisWeek
								? "Cette semaine"
								: "Cette semaine-là"
							: SCOPES[section]
					}
					value={journal.valueOf(current)}
					error={journal.errorOf(current)}
					hasMoved={hasMoved}
					onSave={(raw) => {
						// The question stays while its value changes
						moveTo({ at: current.id });
						return save(current, raw);
					}}
					onAnswer={(raw) => {
						moveTo({ at: current.id });
						if (!save(current, raw)) return;
						timer.current = setTimeout(
							() => moveTo({ after: current.id }),
							ANSWER_SHOWN_MS,
						);
					}}
					// Leaving: the next question is already chosen
					onLeave={(raw) => save(current, raw)}
					onNext={() => moveTo({ after: current.id })}
					onSkip={() => {
						journal.clearErrorOf(current);
						skipped.add(current.id, day);
						moveTo({ after: current.id });
					}}
					onPrevious={
						position > 0
							? () => moveTo({ at: questions[position - 1].id })
							: null
					}
				/>
			) : (
				<>
					<JournalAlertList alerts={alerts ?? []} />
					<JournalEnd
						isToday={isToday}
						section={shown}
						noted={asked[shown].length - shownSkipped}
						skipped={shownSkipped}
						otherLeft={
							shown === "day"
								? 0
								: left(asked[shown === "morning" ? "evening" : "morning"])
										.length
						}
						awaitsSession={
							shown === "morning" &&
							now.hour < EVENING_FROM &&
							asked.evening.length === 0
						}
						checksLeft={left(asked.checks).length}
						onStart={start}
						onClose={() =>
							router.canGoBack() ? router.back() : router.replace("/")
						}
					>
						<JournalDetails
							key={day}
							indicators={asked.details}
							valueOf={journal.valueOf}
							errorOf={journal.errorOf}
							onChange={save}
						/>
					</JournalEnd>
				</>
			)}

			{/* Under the question: an answer that failed behind never moves the cases being tapped */}
			{!isLoading && !newAlert && failed && (
				<Pressable
					onPress={() => {
						if (failed.name === "day") {
							setMain("day");
							setExtra(null);
						} else setExtra(failed.name);
						moveTo({ at: failed.indicator.id });
					}}
					accessibilityRole="button"
					className="gap-1 rounded-card bg-surface p-4 active:opacity-70"
				>
					<Text className="text-sm text-danger" accessibilityRole="alert">
						« {failed.indicator.name} » n’est pas enregistré.
					</Text>
					<Text className="text-sm font-medium text-accent">
						Répondre à nouveau
					</Text>
				</Pressable>
			)}
		</Screen>
	);
}
