import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, View, type ViewProps } from "react-native";

import { SectionLabel } from "@/components/home-section";
import { IndicatorInput } from "@/components/indicator-input";
import { JournalAlertList } from "@/components/journal-alert";
import { JournalDayBar } from "@/components/journal-day-bar";
import { JournalDetails } from "@/components/journal-details";
import { JournalLinks } from "@/components/journal-links";
import { JournalQuestionSkeleton } from "@/components/journal-question";
import { Screen, ScreenMessage } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dateOfDayKey, dayKeyOf, isDayKey } from "@/lib/journal/dates";
import {
	cadenceText,
	groupIndicators,
	type Indicator,
} from "@/lib/journal/indicators";
import { useJournalDay } from "@/lib/journal/use-journal-day";
import { useWatchAlerts } from "@/lib/journal/use-watch-alerts";
import { journalProgress } from "@/lib/journal/values";
import { cn } from "@/lib/utils";

const dayText = (day: string) =>
	format(dateOfDayKey(day), "d MMMM", { locale: fr });

// "Tous les 28 jours, dernier le 3 novembre", "Tous les 28 jours, pas encore noté"
function checkSubtitle(
	indicator: Pick<Indicator, "cadence" | "interval_days">,
	last: string | null,
) {
	const every = cadenceText(indicator);
	return `${every.charAt(0).toUpperCase()}${every.slice(1)}, ${last ? `dernier le ${dayText(last)}` : "pas encore noté"}`;
}

const isDaily = (indicator: Indicator) => indicator.cadence === "daily";

// One cell of a section's card. A line separates two cells, none above a group's first indicator.
function Cell(props: { hasLine: boolean; children: ViewProps["children"] }) {
	return (
		<View className={cn("p-4", props.hasLine && "border-t border-border")}>
			{props.children}
		</View>
	);
}

// The whole journal of a day on one page (« Tout voir »): every question asked with its answer, to
// check, correct or clear one, the week's, the checks and when the next ones come; then the curves and
// the choice of what is noted. Tapping a chosen value clears it.
export default function JournalAll() {
	const params = useLocalSearchParams<{ day?: string }>();
	const today = dayKeyOf(new Date());
	const [picked, setPicked] = useState(
		params.day && isDayKey(params.day) ? params.day : today,
	);
	const day = picked < today ? picked : today;
	const journal = useJournalDay(day);
	const alerts = useWatchAlerts(today);
	const { asked, week, periodicQuery } = journal;
	const later = asked.periodic.filter((item) => !item.state.open);
	const lastOf = (indicator: Indicator) =>
		asked.periodic.find((item) => item.indicator.id === indicator.id)?.state
			.last ?? null;

	const input = (indicator: Indicator) => (
		<IndicatorInput
			key={`${indicator.id}|${day}`}
			indicator={indicator}
			value={journal.valueOf(indicator)}
			error={journal.errorOf(indicator)}
			onChange={(raw) => journal.save(indicator, raw)}
		/>
	);

	// A section's label with « 3 sur 13 », then its indicators in a card, the user's groups named in it
	const renderSection = (label: string, list: Indicator[]) => {
		if (list.length === 0) return null;
		const progress = journalProgress(list, journal.entries, day);
		return (
			<View className="gap-2">
				<View className="flex-row items-end justify-between gap-3">
					<View className="flex-1">
						<SectionLabel label={label} />
					</View>
					<Text className="px-1 text-sm text-muted">
						{progress.filled} sur {progress.total}
					</Text>
				</View>
				<View className="rounded-card bg-surface">
					{groupIndicators(list).map((group, groupIndex) => (
						<View
							key={group.name ?? ""}
							className={cn(groupIndex > 0 && "border-t border-border")}
						>
							{group.name && (
								<Text
									className="px-4 pt-4 text-sm font-semibold text-muted"
									accessibilityRole="header"
								>
									{group.name}
								</Text>
							)}
							{group.indicators.map((indicator, index) => (
								<Cell key={indicator.id} hasLine={index > 0}>
									{input(indicator)}
								</Cell>
							))}
						</View>
					))}
				</View>
			</View>
		);
	};

	const loadError =
		(!journal.indicatorsQuery.data && journal.indicatorsQuery.error) ||
		(!journal.entriesQuery.data && journal.entriesQuery.error);

	return (
		<Screen
			keyboard
			contentContainerClassName="gap-6 pt-3"
			refreshControl={
				<RefreshControl
					refreshing={journal.refreshing}
					onRefresh={journal.refresh}
				/>
			}
			header={<JournalDayBar day={day} today={today} onChange={setPicked} />}
			// Without the saved values, entering one could silently replace another
			state={{
				error:
					loadError &&
					errorMessage(loadError, "Impossible de charger le journal."),
				onRetry: journal.refresh,
			}}
		>
			<Stack.Screen options={{ headerTitle: "Tout voir" }} />
			{journal.isLoading ? (
				<JournalQuestionSkeleton />
			) : (
				<>
					<JournalAlertList alerts={alerts ?? []} />
					{asked.isDivided ? (
						<>
							{renderSection("Matin", asked.morning.filter(isDaily))}
							{renderSection("Soir", asked.evening.filter(isDaily))}
						</>
					) : (
						renderSection(
							day === today ? "Aujourd’hui" : "Ce jour-là",
							asked.day.filter(isDaily),
						)
					)}
					<JournalDetails
						key={day}
						indicators={asked.details}
						valueOf={journal.valueOf}
						errorOf={journal.errorOf}
						onChange={journal.save}
					/>
					{renderSection(
						week.to >= today
							? "Une fois cette semaine"
							: `Semaine du ${dayText(week.from)}`,
						asked.day.filter((indicator) => !isDaily(indicator)),
					)}

					{periodicQuery.isError && (
						<ScreenMessage
							className="py-4"
							message={errorMessage(
								periodicQuery.error,
								"Impossible de charger les mesures notées de temps en temps.",
							)}
							isAlert
							action={{
								label: "Réessayer",
								onPress: () => periodicQuery.refetch(),
							}}
						/>
					)}
					{asked.periodic.length > 0 && (
						<View className="gap-2">
							<SectionLabel label="De temps en temps" />
							{asked.checks.length > 0 && (
								<View className="rounded-card bg-surface">
									{asked.checks.map((indicator, index) => (
										<Cell key={indicator.id} hasLine={index > 0}>
											<View className="gap-1">
												{input(indicator)}
												<Text className="text-sm text-muted">
													{checkSubtitle(indicator, lastOf(indicator))}
												</Text>
											</View>
										</Cell>
									))}
								</View>
							)}
							{later.map((item) => (
								<Text
									key={item.indicator.id}
									className="px-1 text-sm text-muted"
								>
									{item.indicator.name} : à partir du{" "}
									{dayText(item.state.next ?? day)}.
								</Text>
							))}
						</View>
					)}
				</>
			)}

			<JournalLinks />
		</Screen>
	);
}
