import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button } from "heroui-native";
import {
	Check,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	LineChart,
	type LucideIcon,
	PlusCircle,
	SlidersHorizontal,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, View, type ViewProps } from "react-native";

import { Chip } from "@/components/chip";
import { SectionLabel } from "@/components/home-section";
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
	inWindow,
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

// "1 sur 3": the indicators of a section with a value
function progressText(progress: { filled: number; total: number }) {
	return `${progress.filled} sur ${progress.total}`;
}

// A section's small uppercase label, with its progress on the right; a check once it is complete
function SectionHeading(props: {
	label: string;
	progress?: { filled: number; total: number };
}) {
	const colors = useThemeColors();
	const progress = props.progress;
	if (!progress) return <SectionLabel label={props.label} />;
	const complete = progress.total > 0 && progress.filled === progress.total;
	return (
		<View className="flex-row items-end justify-between gap-3">
			<View className="flex-1">
				<SectionLabel label={props.label} />
			</View>
			<View
				className="flex-row items-center gap-1 px-1"
				accessibilityLabel={`${progress.filled} sur ${progress.total} renseigné${progress.filled > 1 ? "s" : ""}`}
			>
				{complete && (
					<Check size={14} color={colors.brand} strokeWidth={2.75} />
				)}
				<Text className="text-sm text-muted">{progressText(progress)}</Text>
			</View>
		</View>
	);
}

// One cell of a section's card: an indicator, or the name of one of the user's groups above its
// indicators. A line separates two cells, none above a group's first indicator.
function Cell(props: { hasLine: boolean; children: ViewProps["children"] }) {
	return (
		<View className={cn("p-4", props.hasLine && "border-t border-border")}>
			{props.children}
		</View>
	);
}

// A row of the links' card: an icon, a label of the same color, a chevron
function LinkRow(props: {
	icon: LucideIcon;
	label: string;
	isFirst: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={cn(
				"min-h-14 flex-row items-center gap-3 py-3 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Icon size={22} color={colors.foreground} />
			<Text className="flex-1 text-base text-foreground">{props.label}</Text>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The journal (ADR-0003): the indicators the user defined, noted day by day. Each value is saved as
// soon as it is entered. Weekly indicators are noted once for the week shown, on its Monday. The
// day-by-day view opens it on a day with a `day` parameter ('yyyy-MM-dd'). A periodic indicator is
// offered once its day has come, and otherwise says when the next one comes: never as late. Three
// sections, each a card: the day's indicators, the week's (folded into one line once all are noted)
// and the open checks, under two counters, the day's and the week's. No safe area edge: the native
// tab bar leaves room for itself at the bottom. An indicator with a condition shows only on the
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
	// The Monday of a week whose section stays open once complete: opened by a tap, or being filled
	const [openWeek, setOpenWeek] = useState<string | null>(null);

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
		? periodicStates(
				// Outside its period a check is not offered
				indicators.filter((indicator) => inWindow(indicator, day)),
				periodicQuery.data,
				day,
			)
		: [];
	const periodicOpen = periodic.filter((item) => item.state.open);
	const periodicLater = periodic.filter((item) => !item.state.open);
	const index = indexEntries(entries);
	// Two counters: what is expected on the day shown, and what is noted once for its week. A check
	// is never expected: it stays out of both.
	const dayProgress = journalProgress(daily, entries, day);
	const weekProgress = journalProgress(weekly, entries, day);
	const weekComplete =
		weekly.length > 0 && weekProgress.filled === weekProgress.total;
	// A complete week folds into one line, unless it was opened, or filled, while on screen
	const weekFolded = weekComplete && openWeek !== week.from;
	const isToday = day === today;
	const summary = [
		daily.length > 0
			? `${isToday ? "Aujourd’hui" : "Ce jour-là"} ${progressText(dayProgress)}`
			: null,
		weekly.length > 0 ? `Semaine ${progressText(weekProgress)}` : null,
	].filter((part) => part !== null);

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
		// The last weekly value entered does not fold the section under the finger
		if (indicator.cadence === "weekly") setOpenWeek(week.from);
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

	// A section's indicators in its card, the user's groups named inside it
	const renderCells = (list: Indicator[]) =>
		groupIndicators(list).flatMap((group, groupIndex) => {
			const cells = group.indicators.map((indicator, index) => (
				<Cell
					key={indicator.id}
					hasLine={
						!(group.name && index === 0) && (groupIndex > 0 || index > 0)
					}
				>
					{renderIndicator(indicator)}
				</Cell>
			));
			if (!group.name) return cells;
			return [
				<View
					key={`group:${group.name}`}
					className={cn(
						"px-4 pt-4",
						groupIndex > 0 && "border-t border-border",
					)}
				>
					<Text
						className="text-sm font-semibold text-muted"
						accessibilityRole="header"
					>
						{group.name}
					</Text>
				</View>,
				...cells,
			];
		});

	const links = (
		<View className="rounded-card bg-surface px-4">
			<LinkRow
				icon={LineChart}
				label="Voir les courbes"
				isFirst
				onPress={() => router.push("/journal-charts")}
			/>
			<LinkRow
				icon={SlidersHorizontal}
				label="Gérer les indicateurs"
				isFirst={false}
				onPress={() => router.push("/indicators")}
			/>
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
							/>
						</Pressable>
					</View>
				</View>
			}
		>
			<View className="flex-row items-center justify-between gap-3">
				<Text className="flex-1 text-sm text-muted">
					{entriesQuery.data && summary.length > 0 ? summary.join(" · ") : " "}
				</Text>
				{!isToday && (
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
					{daily.length > 0 && (
						<View className="gap-2">
							<SectionHeading
								label={isToday ? "Aujourd’hui" : "Ce jour-là"}
								progress={dayProgress}
							/>
							<View className="rounded-card bg-surface">
								{renderCells(daily)}
							</View>
						</View>
					)}

					{weekly.length > 0 && (
						<View className="gap-2">
							<SectionHeading
								label={week.to >= today ? "Cette semaine" : "Cette semaine-là"}
								progress={weekProgress}
							/>
							<Text className="px-1 text-sm text-muted">
								Du {format(dateOfDayKey(week.from), "d", { locale: fr })}
								{week.from.slice(5, 7) === week.to.slice(5, 7)
									? ""
									: format(dateOfDayKey(week.from), " MMMM", {
											locale: fr,
										})}{" "}
								au {format(dateOfDayKey(week.to), "d MMMM", { locale: fr })} · à
								noter une fois
							</Text>
							{weekFolded ? (
								<Pressable
									onPress={() => setOpenWeek(week.from)}
									accessibilityRole="button"
									accessibilityHint="Affiche les indicateurs de la semaine pour corriger une valeur"
									className="min-h-14 flex-row items-center gap-3 rounded-card bg-surface px-4 py-3 active:opacity-70"
								>
									<Text className="flex-1 text-base text-foreground">
										Tout est noté pour cette semaine
									</Text>
									<ChevronDown size={18} color={themeColors.mutedForeground} />
								</Pressable>
							) : (
								<View className="rounded-card bg-surface">
									{renderCells(weekly)}
								</View>
							)}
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
						<View className="gap-2">
							<SectionLabel label="Bilans" />
							<Text className="px-1 text-sm text-muted">
								À noter de temps en temps, le jour où tu les fais.
							</Text>
							{periodicOpen.length > 0 && (
								<View className="rounded-card bg-surface">
									{periodicOpen.map((item, index) => (
										<Cell key={item.indicator.id} hasLine={index > 0}>
											<View className="gap-1">
												{renderIndicator(item.indicator)}
												<Text className="text-sm text-muted">
													{periodicSubtitle(item.indicator, item.state.last)}
												</Text>
											</View>
										</Cell>
									))}
								</View>
							)}
							{periodicLater.map((item) => (
								<Text
									key={item.indicator.id}
									className="px-1 text-sm text-muted"
								>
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
