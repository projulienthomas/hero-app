import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button } from "heroui-native";
import {
	ChevronLeft,
	ChevronRight,
	LineChart,
	PlusCircle,
	SlidersHorizontal,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, View } from "react-native";

import { Chip } from "@/components/chip";
import { IndicatorInput } from "@/components/indicator-input";
import {
	Screen,
	SCREEN_CONTENT,
	ScreenLoading,
	ScreenMessage,
} from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	addDays,
	dateOfDayKey,
	dayKeyOf,
	isDayKey,
	weekOf,
} from "@/lib/journal/dates";
import {
	activeIndicators,
	askedIndicators,
	cadenceText,
	groupIndicators,
	INDICATOR_TEMPLATES,
	type Indicator,
} from "@/lib/journal/indicators";
import {
	entryDateFor,
	indexEntries,
	journalProgress,
	normalizeValue,
} from "@/lib/journal/values";
import { periodicStates } from "@/lib/journal/periodic";
import { sessionFacts } from "@/lib/pathway/model";
import {
	useIndicatorEntries,
	useIndicators,
	usePeriodicDays,
	useSaveEntry,
} from "@/lib/queries/journal";
import { useSessionsRange } from "@/lib/queries/sessions";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// "Tous les 28 jours · dernier le 3 novembre", "Tous les 28 jours · pas encore noté"
function periodicSubtitle(
	indicator: Pick<Indicator, "cadence" | "interval_days">,
	last: string | null,
) {
	const every = cadenceText(indicator);
	const since = last
		? `dernier le ${format(dateOfDayKey(last), "d MMMM", { locale: fr })}`
		: "pas encore noté";
	return `${every.charAt(0).toUpperCase()}${every.slice(1)} · ${since}`;
}

// "Aujourd’hui", "Hier", or the weekday, above the full date
function dayTitle(day: string, today: string) {
	if (day === today) return "Aujourd’hui";
	if (day === addDays(today, -1)) return "Hier";
	return format(dateOfDayKey(day), "EEEE", { locale: fr });
}

// The journal (ADR-0003): the indicators the user defined, noted day by day. Each value is saved as
// soon as it is entered. Weekly indicators are noted once for the week shown, on its Monday. The
// day-by-day view opens it on a day with a `day` parameter ('yyyy-MM-dd'). A periodic indicator is
// offered once its day has come, and otherwise says when the next one comes: never as late. No safe
// area edge: the
// native tab bar leaves room for itself at the bottom. An indicator with a condition shows only on the
// days it is asked (after a session of its program day, or when a yes / no indicator is « oui »).
export default function Journal() {
	const router = useRouter();
	const params = useLocalSearchParams<{ day?: string }>();
	const themeColors = useThemeColors();
	// The user's local calendar day: the journal never reads a UTC date
	const today = dayKeyOf(new Date());
	// null follows today, so a journal left open overnight shows the new day
	const [pickedDay, setPickedDay] = useState<string | null>(null);
	// A day asked by another screen becomes the day shown
	const [askedDay, setAskedDay] = useState<string | undefined>(undefined);
	if (params.day !== askedDay) {
		setAskedDay(params.day);
		if (params.day && isDayKey(params.day)) {
			setPickedDay(params.day < today ? params.day : null);
		}
	}
	const day = pickedDay !== null && pickedDay < today ? pickedDay : today;
	const week = weekOf(day);

	const indicatorsQuery = useIndicators();
	const entriesQuery = useIndicatorEntries(week.from, week.to);
	const sessionsQuery = useSessionsRange(week.from, week.to);
	const saveEntry = useSaveEntry();
	// Values that could not be saved, by indicator and day
	const [errors, setErrors] = useState<Record<string, string>>({});
	// Pull to refresh, apart from the refetches that follow each saved value
	const [refreshing, setRefreshing] = useState(false);

	const indicators = activeIndicators(indicatorsQuery.data ?? []);
	const entries = entriesQuery.data ?? [];
	// Only the indicators asked on the day shown: a condition not met hides one without it missing
	const asked = askedIndicators(indicators, day, {
		sessions: sessionFacts(sessionsQuery.data ?? []),
		entries,
	});
	const daily = asked.filter((indicator) => indicator.cadence === "daily");
	const weekly = asked.filter((indicator) => indicator.cadence === "weekly");
	const periodicIds = indicators
		.filter((indicator) => indicator.cadence === "periodic")
		.map((indicator) => indicator.id);
	const periodicQuery = usePeriodicDays(periodicIds);
	// Until their history is read, no check is offered: none would look open by mistake
	const periodic = periodicQuery.isSuccess
		? periodicStates(indicators, periodicQuery.data, day)
		: [];
	const periodicOpen = periodic.filter((item) => item.state.open);
	const periodicLater = periodic.filter((item) => !item.state.open);
	const index = indexEntries(entries);
	// A check is never expected: it stays out of the day's progress
	const progress = journalProgress([...daily, ...weekly], entries, day);

	const refresh = async () => {
		setRefreshing(true);
		await Promise.all([
			indicatorsQuery.refetch(),
			entriesQuery.refetch(),
			sessionsQuery.refetch(),
			periodicIds.length > 0 ? periodicQuery.refetch() : null,
		]);
		setRefreshing(false);
	};

	const goTo = (target: string) => {
		Haptics.selectionAsync();
		setPickedDay(target >= today ? null : target);
	};

	const save = (
		indicator: Indicator,
		raw: number | string | boolean | string[] | null,
	) => {
		const date = entryDateFor(indicator, day);
		const key = `${indicator.id}|${date}`;
		const setError = (message: string | null) =>
			setErrors((previous) => {
				const { [key]: _cleared, ...others } = previous;
				return message === null ? others : { ...others, [key]: message };
			});

		const result = normalizeValue(indicator, raw);
		if (!result.ok) {
			setError(result.message);
			return;
		}
		setError(null);
		Haptics.selectionAsync();
		// A promise per value: several can be on their way, each reports its own failure
		saveEntry
			.mutateAsync({ indicatorId: indicator.id, date, value: result.value })
			.catch((error) =>
				setError(errorMessage(error, "Impossible d’enregistrer cette valeur.")),
			);
	};

	const renderIndicator = (indicator: Indicator) => {
		const date = entryDateFor(indicator, day);
		return (
			<IndicatorInput
				key={`${indicator.id}|${date}`}
				indicator={indicator}
				value={index.get(indicator.id, date)}
				error={errors[`${indicator.id}|${date}`]}
				onChange={(raw) => save(indicator, raw)}
			/>
		);
	};

	const links = (
		<View className="flex-row gap-2">
			<Button
				variant="secondary"
				className="flex-1"
				onPress={() => router.push("/journal-charts")}
			>
				<LineChart size={16} color={themeColors.foreground} />
				<Button.Label>Courbes</Button.Label>
			</Button>
			<Button
				variant="secondary"
				className="flex-1"
				onPress={() => router.push("/indicators")}
			>
				<SlidersHorizontal size={16} color={themeColors.foreground} />
				<Button.Label>Gérer les indicateurs</Button.Label>
			</Button>
		</View>
	);

	// The parameter is cleared once applied, so asking for the same day again works too
	useEffect(() => {
		if (params.day) router.setParams({ day: undefined });
	}, [params.day]);

	if (indicatorsQuery.isLoading) {
		return <ScreenLoading />;
	}

	// The journal is read from the server: without it, nothing to show and nothing to overwrite
	if (!indicatorsQuery.data) {
		return (
			<Screen
				edges={[]}
				refreshControl={
					<RefreshControl refreshing={refreshing} onRefresh={refresh} />
				}
				state={{
					error: errorMessage(
						indicatorsQuery.error,
						"Impossible de charger le journal.",
					),
					onRetry: () => indicatorsQuery.refetch(),
				}}
			/>
		);
	}

	if (indicators.length === 0) {
		const hasArchived = indicatorsQuery.data.length > 0;
		return (
			<Screen
				edges={[]}
				contentContainerClassName="flex-grow justify-center gap-6 p-6"
				refreshControl={
					<RefreshControl refreshing={refreshing} onRefresh={refresh} />
				}
			>
				<View className="gap-2">
					<Text className="text-center text-xl font-semibold">
						Ton journal est vide
					</Text>
					<Text className="text-center text-muted">
						Choisis ce que tu veux noter chaque jour ou chaque semaine, puis
						suis son évolution dans le temps.
					</Text>
				</View>
				<Button onPress={() => router.push("/indicator-edit/new")}>
					<PlusCircle size={18} color={themeColors.accentForeground} />
					<Button.Label>Ajouter un indicateur</Button.Label>
				</Button>
				<View className="gap-2">
					<Text className="text-center text-sm text-muted">
						Ou pars d’un modèle :
					</Text>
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
				</View>
				{hasArchived && links}
			</Screen>
		);
	}

	return (
		<Screen
			edges={[]}
			keyboard
			contentContainerClassName="gap-6"
			refreshControl={
				<RefreshControl refreshing={refreshing} onRefresh={refresh} />
			}
			header={
				// Day navigation: never past today
				<View className="border-b border-border px-2 py-2">
					<View
						className={cn(
							"flex-row items-center justify-between",
							SCREEN_CONTENT,
						)}
					>
						<Pressable
							onPress={() => goTo(addDays(day, -1))}
							accessibilityRole="button"
							accessibilityLabel="Jour précédent"
							hitSlop={8}
							className="p-2"
						>
							<ChevronLeft size={24} color={themeColors.foreground} />
						</Pressable>
						<View className="flex-1 items-center">
							<Text className="text-lg font-semibold capitalize">
								{dayTitle(day, today)}
							</Text>
							<Text className="text-sm text-muted">
								{format(dateOfDayKey(day), "d MMMM yyyy", { locale: fr })}
							</Text>
						</View>
						<Pressable
							onPress={() => goTo(addDays(day, 1))}
							disabled={day >= today}
							accessibilityRole="button"
							accessibilityLabel="Jour suivant"
							accessibilityState={{ disabled: day >= today }}
							hitSlop={8}
							className="p-2"
						>
							<ChevronRight
								size={24}
								color={
									day >= today
										? themeColors.mutedForeground
										: themeColors.foreground
								}
								opacity={day >= today ? 0.4 : 1}
							/>
						</Pressable>
					</View>
				</View>
			}
		>
			<View className="flex-row items-center justify-between">
				<Text className="text-sm text-muted">
					{entriesQuery.data
						? `${progress.filled} sur ${progress.total} renseigné${progress.filled > 1 ? "s" : ""}`
						: " "}
				</Text>
				{day !== today && (
					<Pressable
						onPress={() => goTo(today)}
						accessibilityRole="button"
						hitSlop={8}
					>
						<Text className="text-sm font-medium text-accent">
							Revenir à aujourd’hui
						</Text>
					</Pressable>
				)}
			</View>

			{entriesQuery.isLoading ? (
				<ScreenLoading className="py-8" />
			) : !entriesQuery.data ? (
				// Without the saved values, entering one could silently replace another
				<ScreenMessage
					className="py-8"
					message={errorMessage(
						entriesQuery.error,
						"Impossible de charger les valeurs de cette semaine.",
					)}
					isAlert
					action={{
						label: "Réessayer",
						onPress: () => entriesQuery.refetch(),
					}}
				/>
			) : (
				<>
					{groupIndicators(daily).map((group) => (
						<View key={group.name ?? ""} className="gap-4">
							{group.name && (
								<Text className="text-lg font-semibold">{group.name}</Text>
							)}
							{group.indicators.map(renderIndicator)}
						</View>
					))}

					{weekly.length > 0 && (
						<View className="gap-4 rounded-xl bg-default p-4">
							<View>
								<Text className="text-lg font-semibold">
									{week.to >= today ? "Cette semaine" : "Cette semaine-là"}
								</Text>
								<Text className="text-sm text-muted">
									Du {format(dateOfDayKey(week.from), "d MMMM", { locale: fr })}{" "}
									au {format(dateOfDayKey(week.to), "d MMMM", { locale: fr })},
									à noter une fois.
								</Text>
							</View>
							{groupIndicators(weekly).map((group) => (
								<View key={group.name ?? ""} className="gap-4">
									{group.name && (
										<Text className="text-sm font-medium text-muted">
											{group.name}
										</Text>
									)}
									{group.indicators.map(renderIndicator)}
								</View>
							))}
						</View>
					)}

					{periodicIds.length > 0 && periodicQuery.isError && (
						<ScreenMessage
							className="py-4"
							message={errorMessage(
								periodicQuery.error,
								"Impossible de charger les bilans.",
							)}
							isAlert
							action={{
								label: "Réessayer",
								onPress: () => periodicQuery.refetch(),
							}}
						/>
					)}
					{periodic.length > 0 && (
						<View className="gap-4 rounded-xl bg-default p-4">
							<View>
								<Text className="text-lg font-semibold">Bilans</Text>
								<Text className="text-sm text-muted">
									À noter de temps en temps, le jour où tu les fais.
								</Text>
							</View>
							{periodicOpen.map((item) => (
								<View key={item.indicator.id} className="gap-1">
									{renderIndicator(item.indicator)}
									<Text className="text-sm text-muted">
										{periodicSubtitle(item.indicator, item.state.last)}
									</Text>
								</View>
							))}
							{periodicLater.map((item) => (
								<Text key={item.indicator.id} className="text-sm text-muted">
									{item.indicator.name} : prochain bilan à partir du{" "}
									{format(dateOfDayKey(item.state.next ?? day), "d MMMM", {
										locale: fr,
									})}
									.
								</Text>
							))}
						</View>
					)}
				</>
			)}

			{links}
		</Screen>
	);
}
