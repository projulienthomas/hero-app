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
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	View,
} from "react-native";

import { Chip } from "@/components/chip";
import { IndicatorInput } from "@/components/indicator-input";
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
import {
	useIndicatorEntries,
	useIndicators,
	useSaveEntry,
} from "@/lib/queries/journal";
import { useThemeColors } from "@/lib/theme";

// "Aujourd’hui", "Hier", or the weekday, above the full date
function dayTitle(day: string, today: string) {
	if (day === today) return "Aujourd’hui";
	if (day === addDays(today, -1)) return "Hier";
	return format(dateOfDayKey(day), "EEEE", { locale: fr });
}

// The journal (ADR-0003): the indicators the user defined, noted day by day. Each value is saved as
// soon as it is entered. Weekly indicators are noted once for the week shown, on its Monday. The
// day-by-day view opens it on a day with a `day` parameter ('yyyy-MM-dd').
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
	const saveEntry = useSaveEntry();
	// Values that could not be saved, by indicator and day
	const [errors, setErrors] = useState<Record<string, string>>({});

	const indicators = activeIndicators(indicatorsQuery.data ?? []);
	const daily = indicators.filter((indicator) => indicator.cadence === "daily");
	const weekly = indicators.filter(
		(indicator) => indicator.cadence === "weekly",
	);
	const entries = entriesQuery.data ?? [];
	const index = indexEntries(entries);
	const progress = journalProgress(indicators, entries, day);

	const goTo = (target: string) => {
		Haptics.selectionAsync();
		setPickedDay(target >= today ? null : target);
	};

	const save = (
		indicator: Indicator,
		raw: number | string | boolean | null,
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
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<ActivityIndicator size="large" />
			</View>
		);
	}

	// The journal is read from the server: without it, nothing to show and nothing to overwrite
	if (!indicatorsQuery.data) {
		return (
			<View className="flex-1 items-center justify-center gap-4 bg-background p-6">
				<Text className="text-center text-muted">
					{errorMessage(
						indicatorsQuery.error,
						"Impossible de charger le journal.",
					)}
				</Text>
				<Button variant="secondary" onPress={() => indicatorsQuery.refetch()}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	}

	if (indicators.length === 0) {
		const hasArchived = indicatorsQuery.data.length > 0;
		return (
			<ScrollView
				className="flex-1 bg-background"
				contentContainerClassName="flex-grow justify-center gap-6 p-6"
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
				<Button onPress={() => router.push("/indicator/new")}>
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
										pathname: "/indicator/[id]",
										params: { id: "new", template: template.name },
									})
								}
							/>
						))}
					</View>
				</View>
				{hasArchived && links}
			</ScrollView>
		);
	}

	return (
		<KeyboardAvoidingView
			className="flex-1 bg-background"
			behavior={Platform.OS === "ios" ? "padding" : undefined}
			keyboardVerticalOffset={100}
		>
			{/* Day navigation: never past today */}
			<View className="flex-row items-center justify-between border-b border-border px-2 py-2">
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

			<ScrollView
				className="flex-1"
				contentContainerClassName="gap-6 p-4 pb-16"
				keyboardShouldPersistTaps="handled"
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
					<View className="items-center py-8">
						<ActivityIndicator />
					</View>
				) : !entriesQuery.data ? (
					// Without the saved values, entering one could silently replace another
					<View className="items-center gap-4 py-8">
						<Text className="text-center text-muted">
							{errorMessage(
								entriesQuery.error,
								"Impossible de charger les valeurs de cette semaine.",
							)}
						</Text>
						<Button variant="secondary" onPress={() => entriesQuery.refetch()}>
							<Button.Label>Réessayer</Button.Label>
						</Button>
					</View>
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
										Du{" "}
										{format(dateOfDayKey(week.from), "d MMMM", { locale: fr })}{" "}
										au {format(dateOfDayKey(week.to), "d MMMM", { locale: fr })}
										, à noter une fois.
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
					</>
				)}

				{links}
			</ScrollView>
		</KeyboardAvoidingView>
	);
}
