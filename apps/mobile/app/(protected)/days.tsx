import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { ChevronLeft, ChevronRight, NotebookPen } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { IndicatorName } from "@/components/indicator-help";
import { MonthGrid } from "@/components/month-grid";
import { Screen, ScreenLoading, ScreenMessage } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	addMonths,
	dateOfDayKey,
	dayKeyOf,
	mondayOf,
	monthOf,
} from "@/lib/journal/dates";
import {
	activeIndicators,
	askedIndicators,
	pinnedIndicators,
	routineIndicators,
} from "@/lib/journal/indicators";
import {
	displayValue,
	entryDateFor,
	indexEntries,
	journalProgress,
} from "@/lib/journal/values";
import { shortDay } from "@/lib/pathway/explain";
import { sessionFacts } from "@/lib/pathway/model";
import { currentPathways } from "@/lib/pathway/overview";
import { pathwayState } from "@/lib/pathway/position";
import { dayStatuses, streak } from "@/lib/pathway/streaks";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import { usePathways } from "@/lib/queries/pathways";
import { useSessionsRange } from "@/lib/queries/sessions";
import { useThemeColors } from "@/lib/theme";

// One figure of the month's summary
function Figure(props: { value: number; label: string }) {
	return (
		<View className="flex-1 items-center gap-0.5">
			<Text className="text-2xl font-semibold">{props.value}</Text>
			<Text className="text-center text-xs text-muted">{props.label}</Text>
		</View>
	);
}

// Day by day: a month of sessions and journal as a calendar, and what was done on the day picked. Never
// goes past the current month; an empty day is only empty.
export default function Days() {
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const thisMonth = monthOf(today).from;
	// null follows today
	const [pickedMonth, setPickedMonth] = useState<string | null>(null);
	const [pickedDay, setPickedDay] = useState<string | null>(null);
	const month = monthOf(
		pickedMonth !== null && pickedMonth < thisMonth ? pickedMonth : thisMonth,
	);
	const last = month.to < today ? month.to : today;
	const selected =
		pickedDay !== null && pickedDay >= month.from && pickedDay <= last
			? pickedDay
			: last;

	const sessionsQuery = useSessionsRange(month.from, month.to);
	const indicatorsQuery = useIndicators();
	// From the Monday of the first week: a weekly value of the month's first days is noted there
	const entriesQuery = useIndicatorEntries(mondayOf(month.from), month.to);
	const pathwaysQuery = usePathways();

	const allIndicators = indicatorsQuery.data ?? [];
	const indicators = activeIndicators(allIndicators);
	const pinned = pinnedIndicators(allIndicators);
	const entries = entriesQuery.data ?? [];
	const index = indexEntries(entries);
	const sessions = sessionsQuery.data ?? [];
	const facts = sessionFacts(sessions);
	const statuses = dayStatuses(month.from, last, facts, allIndicators, entries);
	const activeCount = statuses.filter((status) => status.active).length;
	const sessionsDone = statuses.reduce(
		(sum, status) => sum + status.sessionsDone,
		0,
	);
	const bestStreak = streak(statuses, last).best;

	const dayIds = new Set(
		facts.filter((fact) => fact.day === selected).map((fact) => fact.id),
	);
	const daySessions = sessions.filter((session) => dayIds.has(session.id));
	// A periodic indicator is noted when its day comes: never counted as missing here
	// An indicator with a condition counts only on the days it is asked
	const progress = journalProgress(
		askedIndicators(routineIndicators(indicators), selected, {
			sessions: facts,
			entries,
		}),
		entries,
		selected,
	);

	// The stage each pathway was in that day, and the days a pathway changed stage
	const followed = currentPathways(pathwaysQuery.data ?? []);
	const markedDays = new Set(
		followed.flatMap((pathway) =>
			pathway.transitions.map((transition) => transition.effective_on),
		),
	);
	const stagesOfDay = followed.flatMap((pathway) => {
		const state = pathwayState(
			pathway.id,
			pathway.stages,
			pathway.transitions,
			selected,
		);
		const changes = pathway.transitions.filter(
			(transition) => transition.effective_on === selected,
		);
		if (state.status === "not_started") return [];
		return [
			{
				pathway,
				stageId: state.stageId,
				text:
					state.status === "finished"
						? `Parcours terminé le ${shortDay(state.finishedOn ?? selected)}`
						: `${state.stageName ?? "Étape supprimée"}, jour ${state.daysInStage}`,
				changed: changes.length > 0,
			},
		];
	});

	const goToMonth = (offset: -1 | 1) => {
		const target = addMonths(month.from, offset);
		if (target > thisMonth) return;
		Haptics.selectionAsync();
		setPickedMonth(target >= thisMonth ? null : target);
		setPickedDay(null);
	};

	const isLoading =
		sessionsQuery.isLoading ||
		indicatorsQuery.isLoading ||
		entriesQuery.isLoading;
	const error =
		(!sessionsQuery.data && sessionsQuery.error) ||
		(!indicatorsQuery.data && indicatorsQuery.error) ||
		(!entriesQuery.data && entriesQuery.error) ||
		null;
	const isCurrentMonth = month.from === thisMonth;

	return (
		<Screen contentContainerClassName="gap-5">
			<View className="flex-row items-center justify-between">
				<Pressable
					onPress={() => goToMonth(-1)}
					accessibilityRole="button"
					accessibilityLabel="Mois précédent"
					hitSlop={8}
					className="p-2"
				>
					<ChevronLeft size={24} color={colors.foreground} />
				</Pressable>
				<Text className="text-lg font-semibold capitalize">
					{format(dateOfDayKey(month.from), "MMMM yyyy", { locale: fr })}
				</Text>
				<Pressable
					onPress={() => goToMonth(1)}
					disabled={isCurrentMonth}
					accessibilityRole="button"
					accessibilityLabel="Mois suivant"
					accessibilityState={{ disabled: isCurrentMonth }}
					hitSlop={8}
					className="p-2"
				>
					<ChevronRight
						size={24}
						color={isCurrentMonth ? colors.mutedForeground : colors.foreground}
						opacity={isCurrentMonth ? 0.4 : 1}
					/>
				</Pressable>
			</View>

			{/* Under the month navigation, which stays usable while a month loads */}
			{isLoading ? (
				<ScreenLoading className="py-12" />
			) : error ? (
				<ScreenMessage
					className="py-12"
					message={errorMessage(error, "Impossible de charger ce mois.")}
					isAlert
					action={{
						label: "Réessayer",
						onPress: () => {
							sessionsQuery.refetch();
							indicatorsQuery.refetch();
							entriesQuery.refetch();
						},
					}}
				/>
			) : (
				<>
					<MonthGrid
						from={month.from}
						to={month.to}
						today={today}
						selected={selected}
						statuses={statuses}
						markedDays={markedDays}
						onSelect={(day) => {
							Haptics.selectionAsync();
							setPickedDay(day);
						}}
					/>

					<View className="gap-4 rounded-card bg-surface p-4">
						<Text className="text-lg font-semibold capitalize">
							{selected === today
								? "Aujourd’hui"
								: format(dateOfDayKey(selected), "EEEE d MMMM", {
										locale: fr,
									})}
						</Text>

						{stagesOfDay.length > 0 && (
							<View className="gap-2">
								<Text className="text-sm font-medium text-muted">Parcours</Text>
								{stagesOfDay.map((item) => (
									<Pressable
										key={item.pathway.id}
										onPress={() =>
											router.push(
												item.stageId
													? `/stage/${item.stageId}`
													: `/pathway/${item.pathway.id}`,
											)
										}
										accessibilityRole="button"
										className="flex-row items-center gap-3 rounded-xl bg-default px-3 py-2.5 active:opacity-70"
									>
										<View
											className={
												item.changed
													? "h-2 w-2 rounded-full border border-accent"
													: "h-2 w-2 rounded-full bg-accent"
											}
										/>
										<View className="flex-1">
											{followed.length > 1 && (
												<Text className="text-xs text-muted" numberOfLines={1}>
													{item.pathway.name}
												</Text>
											)}
											<Text className="text-base" numberOfLines={1}>
												{item.text}
											</Text>
										</View>
										{item.changed && (
											<Text className="text-xs text-accent">
												changement d’étape
											</Text>
										)}
										<ChevronRight size={16} color={colors.mutedForeground} />
									</Pressable>
								))}
							</View>
						)}

						<View className="gap-2">
							<Text className="text-sm font-medium text-muted">Séances</Text>
							{daySessions.length === 0 ? (
								<Text className="text-sm text-muted">
									Aucune séance ce jour-là
								</Text>
							) : (
								daySessions.map((session) => (
									<Pressable
										key={session.id}
										onPress={() => router.push(`/session/${session.id}`)}
										accessibilityRole="button"
										className="flex-row items-center gap-3 rounded-xl bg-default px-3 py-2.5 active:opacity-70"
									>
										<View
											className={
												session.is_done
													? "h-2 w-2 rounded-full bg-accent"
													: "h-2 w-2 rounded-full border border-muted"
											}
										/>
										<Text className="flex-1 text-base" numberOfLines={1}>
											{session.label ?? "Séance"}
										</Text>
										<Text className="text-sm text-muted">
											{session.is_done
												? format(new Date(session.date_session), "HH:mm")
												: "en cours"}
										</Text>
										<ChevronRight size={16} color={colors.mutedForeground} />
									</Pressable>
								))
							)}
						</View>

						<View className="gap-2">
							<Text className="text-sm font-medium text-muted">
								{indicators.length > 0
									? `Journal : ${progress.filled} sur ${progress.total}`
									: "Journal"}
							</Text>
							{pinned.map((indicator) => {
								const entry = index.get(
									indicator.id,
									entryDateFor(indicator, selected),
								);
								return (
									<View
										key={indicator.id}
										className="flex-row items-baseline justify-between gap-4"
									>
										<IndicatorName
											indicator={indicator}
											className="text-base"
										/>
										<Text className="text-base font-medium">
											{entry ? displayValue(indicator, entry) : "–"}
										</Text>
									</View>
								);
							})}
							<Button
								variant="secondary"
								onPress={() =>
									indicators.length > 0
										? router.navigate({
												pathname: "/journal",
												params: { day: selected },
											})
										: router.push("/indicator-edit/new")
								}
							>
								<NotebookPen size={16} color={colors.foreground} />
								<Button.Label>
									{indicators.length === 0
										? "Commencer un journal"
										: progress.filled >= progress.total
											? "Voir le journal de ce jour"
											: "Compléter le journal de ce jour"}
								</Button.Label>
							</Button>
						</View>
					</View>

					{activeCount === 0 ? (
						<Text className="text-center text-muted">
							Rien de noté ce mois-ci
						</Text>
					) : (
						<View className="flex-row rounded-card bg-surface p-4">
							<Figure
								value={activeCount}
								label={`jour${activeCount > 1 ? "s" : ""} actif${activeCount > 1 ? "s" : ""}`}
							/>
							<Figure
								value={sessionsDone}
								label={sessionsDone > 1 ? "séances" : "séance"}
							/>
							<Figure value={bestStreak} label="meilleure série" />
						</View>
					)}
				</>
			)}
		</Screen>
	);
}
