import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { NotebookPen } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { View } from "react-native";

import {
	HomeRow,
	HomeSection,
	RowMark,
	StartButton,
} from "@/components/home-section";
import type { DueItem } from "@/lib/pathway/cadence";
import {
	dailyText,
	isDayDone,
	isJournalDone,
	journalText,
	sharedNames,
	todayLabel,
	weekDots,
	weekDotsLabel,
	weeklyText,
	type HomePlan,
} from "@/lib/pathway/home";
import type { ActiveDay } from "@/lib/pathway/model";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Starting a session from a row: one for the whole screen, so one start runs at a time */
export type Starter = {
	/** The day being started; undefined when nothing is starting */
	pendingDayId: string | null | undefined;
	start: (day: { id: string; name: string }) => void;
	resume: (sessionId: string) => void;
};

/** The program's name over a day whose name another row shares (sharedNames) */
const overlineOf = (item: DueItem, plan: HomePlan) =>
	sharedNames(plan).has(item.name) ? item.programName : null;

function DayAction(props: {
	item: DueItem;
	variant: "primary" | "secondary";
	starter: Starter;
}) {
	const item = props.item;
	if (isDayDone(item) || item.status === "waiting") return null;
	const label = item.inProgressId ? "Reprendre" : "Démarrer";
	return (
		<StartButton
			label={label}
			variant={props.variant}
			accessibilityLabel={`${label} ${item.name}`}
			isPending={props.starter.pendingDayId === item.dayId}
			isDisabled={props.starter.pendingDayId !== undefined}
			onPress={() =>
				item.inProgressId
					? props.starter.resume(item.inProgressId)
					: props.starter.start({ id: item.dayId, name: item.name })
			}
		/>
	);
}

// « Aujourd’hui · 1 sur 2 »: only what is due every day, the program days done n times a day and the
// journal, one row each. The label counts these rows and says calmly when everything is done.
export function TodayCard(props: {
	plan: HomePlan;
	now: Date;
	starter: Starter;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const today = props.plan.today;
	const complete = today.total > 0 && today.done >= today.total;
	// Whether everything was done at the last render: the haptic is for the moment it becomes true
	const wasComplete = useRef<boolean | null>(null);

	useEffect(() => {
		// A light tap when the day becomes complete, not when the screen opens on a complete day
		if (wasComplete.current === false && complete) {
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		}
		wasComplete.current = complete;
	}, [complete]);

	if (today.total === 0) return null;
	const journal = props.plan.journal;

	return (
		<HomeSection label={todayLabel(today)}>
			{props.plan.daily.map((item, index) => {
				const done = isDayDone(item);
				const subtitle = dailyText(item, props.now);
				const overline = overlineOf(item, props.plan);
				return (
					<HomeRow
						key={item.dayId}
						isFirst={index === 0}
						mark={
							<RowMark
								state={
									done ? "done" : item.status === "waiting" ? "waiting" : "todo"
								}
							/>
						}
						overline={overline}
						title={item.name}
						subtitle={subtitle}
						isDone={done}
						accessibilityLabel={[
							item.name,
							overline,
							subtitle,
							done ? "fait aujourd’hui" : "à faire aujourd’hui",
						]
							.filter(Boolean)
							.join(", ")}
						action={
							<DayAction
								item={item}
								variant="primary"
								starter={props.starter}
							/>
						}
					/>
				);
			})}
			{journal && (
				<HomeRow
					isFirst={props.plan.daily.length === 0}
					mark={
						isJournalDone(journal) ? (
							<RowMark state="done" />
						) : (
							<View className="h-7 w-7 items-center justify-center rounded-full border-2 border-muted/50">
								<NotebookPen size={13} color={colors.mutedForeground} />
							</View>
						)
					}
					title="Journal du jour"
					subtitle={journalText(journal)}
					isDone={isJournalDone(journal)}
					accessibilityLabel={`Journal du jour, ${journalText(journal)}${isJournalDone(journal) ? ", fait aujourd’hui" : ""}`}
					action={
						isJournalDone(journal) ? null : (
							<Button
								size="sm"
								variant="primary"
								onPress={() => router.push("/journal")}
								accessibilityLabel="Remplir le journal du jour"
							>
								<Button.Label>Remplir</Button.Label>
							</Button>
						)
					}
				/>
			)}
		</HomeSection>
	);
}

/** One dot per session expected this week, the done ones filled */
function WeekDots(props: { item: DueItem }) {
	const dots = weekDots(props.item);
	return (
		<View className="w-8 flex-row flex-wrap items-center justify-center gap-1">
			{Array.from({ length: dots.total }, (_, index) => (
				<View
					key={index}
					className={cn(
						"h-2 w-2 rounded-full",
						index < dots.done ? "bg-accent" : "border-[1.5px] border-muted",
					)}
				/>
			))}
		</View>
	);
}

// « Cette semaine »: the program days done n times a week, whenever the user wants within the week. Never
// counted in today's rows. Hidden when there is none.
export function WeekCard(props: {
	plan: HomePlan;
	now: Date;
	starter: Starter;
}) {
	if (props.plan.weekly.length === 0) return null;
	return (
		<HomeSection label="Cette semaine">
			{props.plan.weekly.map((item, index) => {
				const subtitle = weeklyText(item, props.now);
				const overline = overlineOf(item, props.plan);
				return (
					<HomeRow
						key={item.dayId}
						isFirst={index === 0}
						mark={<WeekDots item={item} />}
						overline={overline}
						title={item.name}
						subtitle={subtitle}
						isDone={isDayDone(item)}
						accessibilityLabel={[
							item.name,
							overline,
							weekDotsLabel(item),
							subtitle,
						]
							.filter(Boolean)
							.join(", ")}
						action={
							<DayAction
								item={item}
								variant="secondary"
								starter={props.starter}
							/>
						}
					/>
				);
			})}
		</HomeSection>
	);
}

// « Programme »: the active program's next day, for its days without a cadence, which come in the
// program's order rather than on a schedule. Hidden when the active program has none.
export function NextDayCard(props: {
	day: ActiveDay | null;
	starter: Starter;
}) {
	const day = props.day;
	if (!day) return null;
	return (
		<HomeSection label="Programme">
			<HomeRow
				isFirst
				mark={<RowMark state="next" />}
				overline="Séance suivante"
				title={day.name}
				subtitle={day.programName}
				accessibilityLabel={`Séance suivante : ${day.name}, ${day.programName}`}
				action={
					<StartButton
						label="Démarrer"
						variant="primary"
						accessibilityLabel={`Démarrer ${day.name}`}
						isPending={props.starter.pendingDayId === day.id}
						isDisabled={props.starter.pendingDayId !== undefined}
						onPress={() => props.starter.start({ id: day.id, name: day.name })}
					/>
				}
			/>
		</HomeSection>
	);
}
