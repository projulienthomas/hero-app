import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import {
	Check,
	ChevronRight,
	Clock,
	NotebookPen,
	Play,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { IndicatorInput } from "@/components/indicator-input";
import { ProgressRing } from "@/components/progress-ring";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import type { Indicator } from "@/lib/journal/indicators";
import {
	entryDateFor,
	normalizeValue,
	type EntryValue,
} from "@/lib/journal/values";
import { availabilityText, type DueItem } from "@/lib/pathway/cadence";
import { useSaveEntry } from "@/lib/queries/journal";
import { useStartSession } from "@/lib/session/use-start-session";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type NextDay = { id: string; name: string; programName: string };

const plural = (count: number, word: string) =>
	`${count} ${word}${count > 1 ? "s" : ""}`;

// The start button of a row: resumes the session of the day started today, or starts a new one
function StartButton(props: {
	label: string;
	isPending: boolean;
	isDisabled: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	return (
		<Button
			size="sm"
			onPress={props.onPress}
			isDisabled={props.isDisabled}
			accessibilityLabel={props.label}
		>
			{props.isPending ? (
				<ActivityIndicator size="small" color={colors.accentForeground} />
			) : (
				<Play
					size={14}
					color={colors.accentForeground}
					fill={colors.accentForeground}
				/>
			)}
			<Button.Label>{props.label}</Button.Label>
		</Button>
	);
}

// One program day with a cadence: what is done today or this week, and what to do next. The name of its
// program is shown when it is not the active one.
function DueRow(props: {
	item: DueItem;
	showProgram: boolean;
	now: Date;
	pendingDayId: string | null | undefined;
	onStart: () => void;
	onResume: (sessionId: string) => void;
}) {
	const colors = useThemeColors();
	const item = props.item;
	const finished = item.status === "done" || item.status === "week_done";
	const weekly = item.cadence === "per_week";
	const progress = weekly
		? `${item.doneWeek} sur ${item.targetWeek} cette semaine`
		: `${item.doneToday} sur ${item.targetToday} aujourd’hui`;
	const weekShare =
		weekly && item.targetWeek
			? Math.min(1, item.doneWeek / item.targetWeek)
			: null;

	return (
		<View className="gap-2 border-t border-border py-3">
			<View className="flex-row items-center gap-3">
				<View
					className={cn(
						"h-8 w-8 items-center justify-center rounded-full",
						finished ? "bg-accent" : "bg-default",
					)}
				>
					{finished ? (
						<Check
							size={16}
							color={colors.accentForeground}
							strokeWidth={2.5}
						/>
					) : item.status === "waiting" ? (
						<Clock size={16} color={colors.mutedForeground} />
					) : (
						<View className="h-2 w-2 rounded-full bg-accent" />
					)}
				</View>
				<View className="flex-1">
					<Text className="text-base font-medium" numberOfLines={1}>
						{item.name}
					</Text>
					{props.showProgram && (
						<Text className="text-xs text-muted" numberOfLines={1}>
							{item.programName}
						</Text>
					)}
					<Text className="text-sm text-muted" numberOfLines={1}>
						{item.status === "waiting" && item.availableAt !== null
							? `${progress} · disponible ${availabilityText(item.availableAt, props.now)}`
							: progress}
					</Text>
				</View>
				{!finished && item.status !== "waiting" && (
					<StartButton
						label={item.inProgressId ? "Reprendre" : "Démarrer"}
						isPending={props.pendingDayId === item.dayId}
						isDisabled={props.pendingDayId !== undefined}
						onPress={() =>
							item.inProgressId
								? props.onResume(item.inProgressId)
								: props.onStart()
						}
					/>
				)}
			</View>
			{weekShare !== null && (
				<View className="ml-11 h-1.5 overflow-hidden rounded-full bg-default">
					<View
						className="h-full rounded-full bg-accent"
						style={{ width: `${weekShare * 100}%` }}
					/>
				</View>
			)}
		</View>
	);
}

// "Aujourd'hui" on the home screen: the ring of the day, the program days due with their cadence, the
// program's next day, the journal and the pinned indicators, and the regularity of the last days.
export function TodayCard(props: {
	now: Date;
	today: string;
	items: DueItem[];
	/** The days of the active program: a due day of another program shows its program's name */
	activeProgramDayIds: string[];
	ring: { done: number; total: number };
	nextDay: NextDay | null;
	/** null: no indicator yet */
	journal: { filled: number; total: number } | null;
	pinned: Indicator[];
	pinnedValue: (indicator: Indicator) => EntryValue | null;
	streak: { current: number; best: number };
	activeDays30: number;
	isLoading: boolean;
	error: unknown;
	onRetry: () => void;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const startSession = useStartSession();
	const saveEntry = useSaveEntry();
	const [errors, setErrors] = useState<Record<string, string>>({});
	// Whether everything was done at the last render: the haptic is for the moment it becomes true
	const wasComplete = useRef<boolean | null>(null);

	const ring = props.ring;
	const complete = ring.total > 0 && ring.done >= ring.total;
	const pendingDayId = startSession.pendingDayId;

	const savePinned = (
		indicator: Indicator,
		raw: number | string | boolean | null,
	) => {
		const date = entryDateFor(indicator, props.today);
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
		saveEntry
			.mutateAsync({ indicatorId: indicator.id, date, value: result.value })
			.catch((error) =>
				setError(errorMessage(error, "Impossible d’enregistrer cette valeur.")),
			);
	};

	useEffect(() => {
		if (props.isLoading) return;
		// A light tap when the day becomes complete, not when the screen opens on a complete day
		if (wasComplete.current === false && complete) {
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		}
		wasComplete.current = complete;
	}, [complete, props.isLoading]);

	if (props.isLoading) {
		return (
			<View className="items-center rounded-2xl bg-surface p-8">
				<ActivityIndicator />
			</View>
		);
	}

	if (props.error) {
		return (
			<View className="items-center gap-4 rounded-2xl bg-surface p-6">
				<Text className="text-center text-muted">
					{errorMessage(props.error, "Impossible de charger la journée.")}
				</Text>
				<Button variant="secondary" onPress={props.onRetry}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	}

	const remaining = ring.total - ring.done;
	const headline =
		ring.total === 0
			? "Ta journée"
			: complete
				? "Tout est fait pour aujourd’hui"
				: `Encore ${remaining} à faire`;
	const subline =
		ring.total === 0
			? "Règle la cadence d’un jour de programme pour le suivre ici."
			: `${ring.done} sur ${ring.total} pour aujourd’hui`;

	return (
		<View className="rounded-2xl bg-surface p-4">
			<View className="flex-row items-center gap-4 pb-2">
				<ProgressRing
					value={ring.done}
					segments={ring.total}
					size={76}
					strokeWidth={7}
					accessibilityLabel={`${ring.done} sur ${ring.total} pour aujourd’hui`}
				>
					{complete ? (
						<Check size={26} color={colors.brand} strokeWidth={2.5} />
					) : (
						<Text className="text-lg font-semibold">
							{ring.total === 0 ? "–" : `${ring.done}/${ring.total}`}
						</Text>
					)}
				</ProgressRing>
				<View className="flex-1 gap-0.5">
					<Text className="text-xs font-semibold uppercase tracking-wide text-muted">
						Aujourd’hui
					</Text>
					<Text className="text-lg font-semibold">{headline}</Text>
					<Text className="text-sm text-muted">{subline}</Text>
				</View>
			</View>

			<View>
				{props.items.map((item) => (
					<DueRow
						key={item.dayId}
						item={item}
						showProgram={!props.activeProgramDayIds.includes(item.dayId)}
						now={props.now}
						pendingDayId={pendingDayId}
						onStart={() =>
							startSession.start({ id: item.dayId, name: item.name })
						}
						onResume={(sessionId) => router.push(`/session/${sessionId}`)}
					/>
				))}

				{props.nextDay && (
					<View className="flex-row items-center gap-3 border-t border-border py-3">
						<View className="h-8 w-8 items-center justify-center rounded-full bg-default">
							<Play size={14} color={colors.mutedForeground} />
						</View>
						<View className="flex-1">
							<Text className="text-sm text-muted">Séance suivante</Text>
							<Text className="text-base font-medium" numberOfLines={1}>
								{props.nextDay.name}
							</Text>
						</View>
						<StartButton
							label="Démarrer"
							isPending={pendingDayId === props.nextDay.id}
							isDisabled={pendingDayId !== undefined}
							onPress={() => {
								const next = props.nextDay;
								if (next) startSession.start({ id: next.id, name: next.name });
							}}
						/>
					</View>
				)}

				<Pressable
					onPress={() =>
						router.push(props.journal ? "/journal" : "/indicator-edit/new")
					}
					accessibilityRole="button"
					className="flex-row items-center gap-3 border-t border-border py-3 active:opacity-70"
				>
					<View
						className={cn(
							"h-8 w-8 items-center justify-center rounded-full",
							props.journal && props.journal.filled >= props.journal.total
								? "bg-accent"
								: "bg-default",
						)}
					>
						{props.journal && props.journal.filled >= props.journal.total ? (
							<Check
								size={16}
								color={colors.accentForeground}
								strokeWidth={2.5}
							/>
						) : (
							<NotebookPen size={15} color={colors.mutedForeground} />
						)}
					</View>
					<View className="flex-1">
						<Text className="text-base font-medium">
							{props.journal ? "Journal" : "Commencer un journal"}
						</Text>
						<Text className="text-sm text-muted">
							{props.journal
								? `${props.journal.filled} sur ${props.journal.total} renseigné${props.journal.filled > 1 ? "s" : ""}`
								: "Note chaque jour ce que tu choisis de suivre"}
						</Text>
					</View>
					<ChevronRight size={18} color={colors.mutedForeground} />
				</Pressable>
			</View>

			{props.pinned.length > 0 && (
				<View className="gap-4 border-t border-border pt-4">
					{props.pinned.map((indicator) => {
						const date = entryDateFor(indicator, props.today);
						return (
							<IndicatorInput
								key={`${indicator.id}|${date}`}
								indicator={indicator}
								value={props.pinnedValue(indicator)}
								error={errors[`${indicator.id}|${date}`]}
								onChange={(raw) => savePinned(indicator, raw)}
							/>
						);
					})}
				</View>
			)}

			<View className="mt-3 flex-row flex-wrap items-center gap-x-2 border-t border-border pt-3">
				{props.streak.current > 0 && (
					<Text className="text-sm font-medium">
						Série : {plural(props.streak.current, "jour")}
					</Text>
				)}
				{props.streak.current > 0 && (
					<Text className="text-sm text-muted">·</Text>
				)}
				<Text className="text-sm text-muted">
					{props.activeDays30} jour{props.activeDays30 > 1 ? "s" : ""} actif
					{props.activeDays30 > 1 ? "s" : ""} sur 30
				</Text>
				{props.streak.best > 1 && props.streak.best > props.streak.current && (
					<>
						<Text className="text-sm text-muted">·</Text>
						<Text className="text-sm text-muted">
							meilleure série : {props.streak.best}
						</Text>
					</>
				)}
			</View>
		</View>
	);
}
