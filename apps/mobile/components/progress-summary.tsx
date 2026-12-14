import { useRouter } from "expo-router";
import {
	CalendarDays,
	LineChart,
	ChevronRight,
	Flame,
	Gauge,
	Trophy,
	type LucideIcon,
} from "lucide-react-native";
import { Pressable, View, type ViewProps } from "react-native";

import { SectionLabel } from "@/components/home-section";
import { ProgressRing } from "@/components/progress-ring";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { WeeklyBars } from "@/components/weekly-bars";
import {
	compareToStart,
	seriesOf,
	trendOf,
	type StartComparison,
} from "@/lib/journal/aggregates";
import { addDays, dayKeyOf } from "@/lib/journal/dates";
import { pinnedIndicators, type Indicator } from "@/lib/journal/indicators";
import {
	displayValue,
	formatNumber,
	latestEntry,
	type Entry,
} from "@/lib/journal/values";
import { errorMessage } from "@/lib/errors";
import { shortDay } from "@/lib/pathway/explain";
import { sessionFacts } from "@/lib/pathway/model";
import {
	activeDayCount,
	dayStatuses,
	streak,
	weeklyActiveDays,
} from "@/lib/pathway/streaks";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import { PATHWAY_HISTORY_DAYS } from "@/lib/queries/pathways";
import {
	useLastSession,
	useSessionsCount,
	useSessionsRange,
} from "@/lib/queries/sessions";
import { useTrophies } from "@/lib/queries/trophies";
import { useThemeColors } from "@/lib/theme";

// Streaks and weekly bars look back a year at most, as the home screen does
const HISTORY_DAYS = PATHWAY_HISTORY_DAYS;
const WEEKS_SHOWN = 8;

const rounded = (value: number) => formatNumber(Math.round(value * 10) / 10);
const days = (count: number) => `${count} jour${count > 1 ? "s" : ""}`;

/** When a value was noted: "aujourd’hui", "hier", "le 3 déc.", "semaine du 30 nov." */
function whenText(indicator: Indicator, date: string, today: string): string {
	if (indicator.cadence === "weekly") return `semaine du ${shortDay(date)}`;
	if (date === today) return "aujourd’hui";
	if (date === addDays(today, -1)) return "hier";
	return `le ${shortDay(date)}`;
}

// A pinned indicator: its latest value, and for a note or a number its average now against its
// beginning ("3,1 en moyenne sur 7 jours · 5,4 au début")
function PinnedRow(props: {
	indicator: Indicator;
	latest: Entry | null;
	comparison: StartComparison | null;
	today: string;
}) {
	const indicator = props.indicator;
	const weekly = indicator.cadence === "weekly";
	const span = weekly ? "4 semaines" : "7 jours";
	const unit = indicator.unit ? ` ${indicator.unit}` : "";
	const comparison = props.comparison;
	const trend = comparison
		? trendOf(comparison.delta, indicator.lower_is_better)
		: null;

	return (
		<View className="gap-0.5">
			<View className="flex-row items-baseline justify-between gap-3">
				<Text className="flex-1 text-base font-medium">{indicator.name}</Text>
				{props.latest ? (
					<Text className="text-base font-semibold">
						{displayValue(indicator, props.latest)}
					</Text>
				) : null}
			</View>
			<Text className="text-sm text-muted">
				{props.latest
					? `Dernière valeur : ${whenText(indicator, props.latest.entry_date, props.today)}`
					: "Aucune valeur pour l’instant"}
			</Text>
			{comparison && comparison.current !== null && (
				<Text className="text-sm text-muted">
					<Text
						className={
							trend?.tone === "good"
								? "text-sm font-semibold text-success"
								: "text-sm font-semibold"
						}
					>
						{rounded(comparison.current)}
						{unit}
					</Text>{" "}
					en moyenne sur {span}
					{comparison.start !== null &&
						` · ${rounded(comparison.start)}${unit} au début`}
				</Text>
			)}
		</View>
	);
}

// One figure among the tiles: an icon, its label, and the figure with its unit
function Tile(props: {
	icon: LucideIcon;
	label: string;
	children: ViewProps["children"];
}) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<View className="flex-1 justify-between gap-2 rounded-2xl bg-surface p-3">
			<View className="flex-row items-center gap-1">
				<Icon size={15} color={colors.mutedForeground} />
				<Text className="text-xs text-muted">{props.label}</Text>
			</View>
			{props.children}
		</View>
	);
}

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
			className={
				props.isFirst
					? "flex-row items-center gap-3 py-3 active:opacity-70"
					: "flex-row items-center gap-3 border-t border-border py-3 active:opacity-70"
			}
		>
			<Icon size={18} color={colors.mutedForeground} />
			<Text className="flex-1 text-base">{props.label}</Text>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The « Synthèse » view of the Progrès tab: the pinned indicators first, the regularity of the last
// weeks, the figures (sessions, trophies, body weight), and the links to the statistics and the
// day-by-day view. `header` stays above the scrolling part (the view picker).
export function ProgressSummary(props: { header: ViewProps["children"] }) {
	const router = useRouter();
	const today = dayKeyOf(new Date());
	const since = addDays(today, -(HISTORY_DAYS - 1));

	const sessionsRange = useSessionsRange(since, today);
	const indicatorsQuery = useIndicators();
	// The same query as the home screen: every entry up to today
	const entriesQuery = useIndicatorEntries(null, today);
	const sessionsCount = useSessionsCount();
	const trophiesQuery = useTrophies();
	const lastSession = useLastSession();

	const facts = sessionFacts(sessionsRange.data ?? []);
	const allIndicators = indicatorsQuery.data ?? [];
	const entries = entriesQuery.data ?? [];
	const statuses = dayStatuses(since, today, facts, allIndicators, entries);
	const currentStreak = streak(statuses, today);
	const active30 = activeDayCount(statuses, today, 30);

	const pinned = pinnedIndicators(allIndicators).map((indicator) => {
		const weekly = indicator.cadence === "weekly";
		const numeric = indicator.kind === "scale" || indicator.kind === "number";
		return {
			indicator,
			latest: latestEntry(entries, indicator.id, today),
			comparison: numeric
				? compareToStart(
						seriesOf(entries, indicator.id, null),
						today,
						weekly ? 28 : 7,
						weekly ? 4 : 7,
					)
				: null,
		};
	});

	const trophies = trophiesQuery.data ?? [];
	const achievedTrophies = trophies.filter((t) => t.achieved).length;
	const weight = lastSession.data?.body_weight ?? null;

	const error =
		(!sessionsRange.data && sessionsRange.error) ||
		(!indicatorsQuery.data && indicatorsQuery.error) ||
		(!entriesQuery.data && entriesQuery.error) ||
		null;

	return (
		// The native tab bar leaves room for itself at the bottom
		<Screen
			edges={[]}
			contentContainerClassName="gap-6"
			header={props.header}
			state={{
				isLoading:
					sessionsRange.isLoading ||
					indicatorsQuery.isLoading ||
					entriesQuery.isLoading,
				error:
					error && errorMessage(error, "Impossible de charger ta progression."),
				onRetry: () => {
					sessionsRange.refetch();
					indicatorsQuery.refetch();
					entriesQuery.refetch();
				},
			}}
		>
			{pinned.length > 0 && (
				<View className="gap-2">
					<SectionLabel label="Indicateurs épinglés" />
					<View className="gap-4 rounded-2xl bg-surface p-4">
						{pinned.map((row) => (
							<PinnedRow
								key={row.indicator.id}
								indicator={row.indicator}
								latest={row.latest}
								comparison={row.comparison}
								today={today}
							/>
						))}
					</View>
				</View>
			)}

			<View className="gap-2">
				<SectionLabel label="Régularité" />
				<View className="flex-row flex-wrap gap-x-2 rounded-2xl bg-surface p-4">
					{currentStreak.current > 0 && (
						<Text className="text-sm font-medium">
							Série : {days(currentStreak.current)} ·
						</Text>
					)}
					<Text className="text-sm text-muted">
						{days(active30)} actif{active30 > 1 ? "s" : ""} sur 30
					</Text>
					{currentStreak.best > 1 &&
						currentStreak.best > currentStreak.current && (
							<Text className="text-sm text-muted">
								· meilleure série : {days(currentStreak.best)}
							</Text>
						)}
				</View>
				<WeeklyBars weeks={weeklyActiveDays(statuses, today, WEEKS_SHOWN)} />
			</View>

			<View className="gap-2">
				<SectionLabel label="En chiffres" />
				<View className="flex-row gap-3">
					<Tile icon={Flame} label="Séances">
						<Text className="text-2xl font-bold">
							{sessionsCount.data ?? "–"}
						</Text>
					</Tile>
					<Pressable
						onPress={() => router.push("/trophies")}
						accessibilityRole="button"
						accessibilityLabel={`Trophées : ${achievedTrophies} sur ${trophies.length}`}
						className="flex-1 active:opacity-70"
					>
						<Tile icon={Trophy} label="Trophées">
							<View className="flex-row items-center gap-2">
								<ProgressRing
									value={
										trophies.length > 0 ? achievedTrophies / trophies.length : 0
									}
									size={26}
									strokeWidth={3.5}
								/>
								<Text className="text-lg font-bold">
									{trophiesQuery.data
										? `${achievedTrophies}/${trophies.length}`
										: "–"}
								</Text>
							</View>
						</Tile>
					</Pressable>
					<Tile icon={Gauge} label="Poids">
						<Text className="text-2xl font-bold">
							{weight ? formatNumber(weight) : "–"}
							{weight ? <Text className="text-sm text-muted"> kg</Text> : null}
						</Text>
					</Tile>
				</View>
			</View>

			<View className="rounded-2xl bg-surface px-4">
				<LinkRow
					icon={LineChart}
					label="Statistiques"
					isFirst
					onPress={() => router.push("/stats")}
				/>
				<LinkRow
					icon={CalendarDays}
					label="Jour par jour"
					isFirst={false}
					onPress={() => router.push("/days")}
				/>
			</View>
		</Screen>
	);
}
