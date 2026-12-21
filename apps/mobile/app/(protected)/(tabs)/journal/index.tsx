import * as Haptics from "expo-haptics";
import {
	Stack,
	useFocusEffect,
	useLocalSearchParams,
	useRouter,
} from "expo-router";
import { Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, View } from "react-native";

import { Chip } from "@/components/chip";
import { JournalDayBar } from "@/components/journal-day-bar";
import { JournalLinkRow, JournalLinks } from "@/components/journal-links";
import {
	JournalQuestion,
	JournalQuestionSkeleton,
} from "@/components/journal-question";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf, isDayKey } from "@/lib/journal/dates";
import { INDICATOR_TEMPLATES, type Indicator } from "@/lib/journal/indicators";
import {
	nextQuestion,
	unanswered,
	type JournalSection,
} from "@/lib/journal/questions";
import { useJournalDay } from "@/lib/journal/use-journal-day";
import { useThemeColors } from "@/lib/theme";

// How long the answer chosen shows before the next question: enough to see it, and to absorb a double
// tap that would answer the next one
const ANSWER_SHOWN_MS = 250;

// The question shown: one in particular, or the next one open after another (null: from the start)
type Cursor = { at: string } | { after: string | null };

const plural = (count: number, one: string, many: string) =>
	`${count} ${count > 1 ? many : one}`;

// The journal (ADR-0003), one question at a time: only what the day shown asks, one tap to answer,
// each value saved as soon as it is given, then a clear end. What is noted once a week and the checks
// wait on the end screen, never counted in the day. « Tout voir » (all.tsx) is the whole list. The
// day-by-day view opens it on a day with a `day` parameter ('yyyy-MM-dd').
export default function Journal() {
	const router = useRouter();
	const params = useLocalSearchParams<{ day?: string }>();
	const colors = useThemeColors();
	// The user's local calendar day: the journal never reads a UTC date
	const today = dayKeyOf(new Date());
	// null follows today, so a journal left open overnight shows the new day
	const [pickedDay, setPickedDay] = useState<string | null>(null);
	// A day asked by another screen becomes the day shown
	const [askedDay, setAskedDay] = useState<string | undefined>(undefined);
	const [section, setSection] = useState<JournalSection>("day");
	const [cursor, setCursor] = useState<Cursor>({ after: null });
	// Questions left without an answer on purpose, `id|day`: not asked again until the user wants to
	const [skipped, setSkipped] = useState<string[]>([]);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const day = pickedDay !== null && pickedDay < today ? pickedDay : today;
	const [shownDay, setShownDay] = useState(day);
	if (params.day !== askedDay) {
		setAskedDay(params.day);
		if (params.day && isDayKey(params.day)) {
			setPickedDay(params.day < today ? params.day : null);
		}
	}
	// Another day starts from its first open question
	if (day !== shownDay) {
		setShownDay(day);
		setSection("day");
		setCursor({ after: null });
	}

	const journal = useJournalDay(day);
	const isToday = day === today;
	const questions = journal.asked[section];
	const left = (list: Indicator[]) => unanswered(list, journal.entries, day);
	const skipKey = (id: string) => `${id}|${day}`;
	const open = left(questions).filter(
		(indicator) => !skipped.includes(skipKey(indicator.id)),
	);
	const current =
		("at" in cursor
			? questions.find((indicator) => indicator.id === cursor.at)
			: null) ??
		nextQuestion(questions, open, "after" in cursor ? cursor.after : null);
	const isOver = !journal.isLoading && current === null;
	const hasMoved = "at" in cursor || cursor.after !== null;

	const stopTimer = () => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
	};

	const moveTo = (next: Cursor) => {
		stopTimer();
		setCursor(next);
	};

	const start = (target: JournalSection) => {
		const ids = journal.asked[target].map((indicator) => skipKey(indicator.id));
		setSkipped((previous) => previous.filter((key) => !ids.includes(key)));
		setSection(target);
		moveTo({ after: null });
	};

	// The first answer that could not be saved, other than the question shown (which says it itself)
	const failed = (["day", "week", "checks"] as const)
		.flatMap((name) =>
			journal.asked[name].map((indicator) => ({ name, indicator })),
		)
		.find(
			(item) =>
				item.indicator.id !== current?.id && journal.errorOf(item.indicator),
		);

	// Coming back to the tab: the day's first open question, or its end
	useFocusEffect(
		useCallback(() => {
			setSection("day");
			setCursor({ after: null });
			return () => {
				if (timer.current) clearTimeout(timer.current);
			};
		}, []),
	);

	// The parameter is cleared once applied, so asking for the same day again works too
	useEffect(() => {
		if (params.day) router.setParams({ day: undefined });
	}, [params.day]);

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
				edges={[]}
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
				edges={[]}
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
	const dayLeft = left(journal.asked.day).length;
	const noted = journal.asked.day.length - dayLeft;
	const weekLeft = left(journal.asked.week).length;
	const checksLeft = left(journal.asked.checks).length;
	const isThisWeek = journal.week.to >= today;

	return (
		<Screen
			edges={[]}
			keyboard
			contentContainerClassName="gap-5 pt-3"
			refreshControl={refreshControl}
			header={<JournalDayBar day={day} today={today} onChange={setPickedDay} />}
		>
			<Stack.Screen
				options={{
					headerRight: () => (
						<Pressable
							onPress={() =>
								router.push({ pathname: "/journal/all", params: { day } })
							}
							accessibilityRole="button"
							accessibilityLabel="Tout voir"
							accessibilityHint="Affiche toutes les questions et tes réponses"
							className="min-h-11 justify-center px-2 active:opacity-70"
						>
							<Text className="text-base text-accent">Tout voir</Text>
						</Pressable>
					),
				}}
			/>

			{journal.isLoading ? (
				<JournalQuestionSkeleton />
			) : current ? (
				<JournalQuestion
					key={`${current.id}|${day}`}
					indicator={current}
					position={position + 1}
					total={questions.length}
					scope={
						section === "week"
							? isThisWeek
								? "Cette semaine"
								: "Cette semaine-là"
							: section === "checks"
								? "De temps en temps"
								: null
					}
					value={journal.valueOf(current)}
					error={journal.errorOf(current)}
					hasMoved={hasMoved}
					onSave={(raw) => {
						// The question stays while its value changes
						moveTo({ at: current.id });
						return journal.save(current, raw);
					}}
					onAnswer={(raw) => {
						moveTo({ at: current.id });
						if (!journal.save(current, raw)) return;
						timer.current = setTimeout(
							() => moveTo({ after: current.id }),
							ANSWER_SHOWN_MS,
						);
					}}
					onNext={() => moveTo({ after: current.id })}
					onSkip={() => {
						journal.clearErrorOf(current);
						setSkipped((previous) => [...previous, skipKey(current.id)]);
						moveTo({ after: current.id });
					}}
					onPrevious={
						position > 0
							? () => moveTo({ at: questions[position - 1].id })
							: null
					}
				/>
			) : (
				<View className="gap-6 pt-6">
					<View className="items-center gap-3" accessible>
						<View className="h-16 w-16 items-center justify-center rounded-full bg-accent">
							<Check
								size={32}
								color={colors.accentForeground}
								strokeWidth={3}
							/>
						</View>
						<Text
							className="text-center text-2xl font-semibold"
							accessibilityRole="header"
						>
							{journal.asked.day.length === 0
								? isToday
									? "Rien à noter aujourd’hui"
									: "Rien à noter ce jour-là"
								: isToday
									? "C’est fini pour aujourd’hui"
									: "C’est fini pour ce jour-là"}
						</Text>
						{journal.asked.day.length > 0 && (
							<Text className="text-center text-muted">
								{plural(noted, "réponse notée", "réponses notées")}
								{dayLeft > 0
									? `, ${plural(dayLeft, "question passée", "questions passées")}`
									: ""}
								.
							</Text>
						)}
					</View>

					{(dayLeft > 0 || weekLeft > 0 || checksLeft > 0) && (
						<View className="gap-2">
							<Text className="px-1 text-sm text-muted">Si tu veux</Text>
							<View className="rounded-card bg-surface px-4">
								{dayLeft > 0 && (
									<JournalLinkRow
										label="Revenir aux questions passées"
										isFirst
										onPress={() => start("day")}
									/>
								)}
								{weekLeft > 0 && (
									<JournalLinkRow
										label={
											isThisWeek ? "Noter la semaine" : "Noter cette semaine-là"
										}
										detail={`${plural(weekLeft, "question", "questions")}, une fois par semaine`}
										isFirst={dayLeft === 0}
										onPress={() => start("week")}
									/>
								)}
								{checksLeft > 0 && (
									<JournalLinkRow
										label="Noter une mesure"
										detail={`${plural(checksLeft, "question", "questions")} de temps en temps`}
										isFirst={dayLeft === 0 && weekLeft === 0}
										onPress={() => start("checks")}
									/>
								)}
							</View>
						</View>
					)}
				</View>
			)}

			{/* Under the question: an answer that failed behind never moves the cases being tapped */}
			{!journal.isLoading && failed && (
				<Pressable
					onPress={() => {
						setSection(failed.name);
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
