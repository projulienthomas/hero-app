import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
	AlertTriangle,
	Check,
	ChevronRight,
	Flag,
	Plus,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CopyForClaude } from "@/components/copy-for-claude";
import { FoldRow, LinkRow } from "@/components/fold";
import {
	DueReminderRow,
	PathwayReminders,
} from "@/components/pathway-reminders";
import { PathwayPreviewCard } from "@/components/pathway-preview";
import { proposalText } from "@/components/pathway-summary";
import { Screen } from "@/components/screen";
import { StartPathway } from "@/components/start-pathway";
import { StartSheet } from "@/components/start-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { plural, shortDay } from "@/lib/pathway/explain";
import { criteriaDays, sessionFacts } from "@/lib/pathway/model";
import { currentPathways, overviewOf } from "@/lib/pathway/overview";
import {
	orderedTransitions,
	type TimelineSegment,
} from "@/lib/pathway/position";
import { pathwayPreview } from "@/lib/pathway/preview";
import { dueReminders } from "@/lib/pathway/reminders";
import { placeText, stageDatesText, stageWord } from "@/lib/pathway/start";
import { usePathwayData, useSetMainPathway } from "@/lib/queries/pathways";
import type { TransitionRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The dot of a stage on the vertical rail
function RailDot(props: { state: TimelineSegment["state"] }) {
	const colors = useThemeColors();
	if (props.state === "past") {
		return (
			<View className="h-6 w-6 items-center justify-center rounded-full bg-accent">
				<Check size={13} color={colors.accentForeground} strokeWidth={3} />
			</View>
		);
	}
	if (props.state === "current") {
		return (
			<View className="h-6 w-6 items-center justify-center rounded-full border-2 border-accent bg-background">
				<View className="h-2.5 w-2.5 rounded-full bg-accent" />
			</View>
		);
	}
	return (
		<View className="h-6 w-6 rounded-full border-2 border-default bg-background" />
	);
}

// The stages from top to bottom, each with its dates in one line. Everything else about a stage is on
// its own screen.
function StageRail(props: { segments: TimelineSegment[] }) {
	const router = useRouter();
	const colors = useThemeColors();
	return (
		<View className="rounded-card bg-surface px-4 py-1">
			{props.segments.map((segment, index) => {
				const isLast = index === props.segments.length - 1;
				const isCurrent = segment.state === "current";
				return (
					<Pressable
						key={segment.stageId}
						onPress={() => router.push(`/stage/${segment.stageId}`)}
						accessibilityRole="button"
						className="flex-row gap-3 active:opacity-70"
					>
						<View className="items-center pt-4">
							<RailDot state={segment.state} />
							{!isLast && (
								<View
									className={cn(
										"-mb-4 w-0.5 flex-1",
										segment.state === "past" ? "bg-accent" : "bg-default",
									)}
								/>
							)}
						</View>
						<View className="flex-1 flex-row items-center gap-2 py-3.5">
							<View className="flex-1 gap-0.5">
								<Text
									className={cn(
										"text-base",
										isCurrent ? "font-semibold" : "font-medium",
										segment.state === "skipped" && "text-muted",
									)}
								>
									{segment.name}
								</Text>
								<Text
									className={cn(
										"text-sm",
										isCurrent ? "text-accent" : "text-muted",
									)}
								>
									{stageDatesText(segment, shortDay)}
								</Text>
							</View>
							<ChevronRight size={16} color={colors.mutedForeground} />
						</View>
					</Pressable>
				);
			})}
		</View>
	);
}

// A line of the history in words
function historyText(transition: TransitionRow) {
	const name = transition.to_stage_name
		? `« ${transition.to_stage_name} »`
		: "Étape supprimée";
	switch (transition.kind) {
		case "start":
			return `Début avec ${name}`;
		case "advance":
			return `${name} atteinte`;
		case "retreat":
			return `Retour à ${name}`;
		case "jump":
			return `Passage à ${name}`;
		case "finish":
			return "Programme terminé";
	}
}

// A pathway: where it stands and its stages, one line each. Not started, the whole of it can be read
// before the card that starts it, and nothing else starts it. Started, its date opens the sheet that corrects it. What is asked
// for less often (reminders, history, the other pathways, the copy) is folded below.
export default function PathwayScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const data = usePathwayData(today);
	const setMain = useSetMainPathway();
	const [isCorrecting, setIsCorrecting] = useState(false);

	const all = data.pathways.data ?? [];
	const pathway = all.find((item) => item.id === params.id);

	if (data.isLoading || data.error || !pathway) {
		return (
			<>
				<Stack.Screen options={{ headerTitle: "Programme" }} />
				<Screen
					state={{
						isLoading: data.isLoading,
						error: data.error
							? errorMessage(data.error, "Impossible de charger ce programme.")
							: "Ce programme n’existe plus.",
						onRetry: data.error ? data.refetch : undefined,
					}}
				/>
			</>
		);
	}

	const overview = overviewOf(
		pathway,
		{
			today,
			indicators: data.indicators.data ?? [],
			entries: data.entries.data ?? [],
			sessions: sessionFacts(data.sessions.data ?? []),
			programDays: criteriaDays(data.programs.data ?? []),
			performances: data.performances,
		},
		data.snoozes,
	);
	const state = overview.state;
	const current = currentPathways(all);
	const isMain = current[0]?.id === pathway.id;
	const others = current.filter((item) => item.id !== pathway.id);
	const history = [...orderedTransitions(pathway.transitions, today)].reverse();
	const due = dueReminders(pathway.reminders, state.startedOn, today);
	const proposal = proposalText({ pathway, overview });
	const isWatch =
		overview.proposal?.kind === "retreat" ||
		overview.proposal?.kind === "alert";
	const isStarted = state.status !== "not_started";

	return (
		<>
			<Stack.Screen
				options={{
					headerTitle: "Programme",
					headerRight: () => (
						<Pressable
							onPress={() => router.push(`/pathway-edit/${pathway.id}`)}
							accessibilityRole="button"
							hitSlop={8}
							// Room inside the header's button, as for the gear of the home screen
							className="items-center justify-center px-1 active:opacity-70"
						>
							<Text
								className="text-base text-accent"
								maxFontSizeMultiplier={1.3}
							>
								Modifier
							</Text>
						</Pressable>
					),
				}}
			/>
			<Screen contentContainerClassName="gap-5">
				<View className="gap-1 px-1">
					<Text className="text-2xl font-semibold" accessibilityRole="header">
						{pathway.name}
					</Text>
					<Text className="text-base text-muted">
						{pathway.archived_at ? "Archivé" : placeText(pathway.stages, state)}
					</Text>
				</View>

				{proposal && state.stageId && (
					<Pressable
						onPress={() => router.push(`/stage/${state.stageId}`)}
						accessibilityRole="button"
						className={cn(
							"flex-row items-center gap-3 rounded-card p-4 active:opacity-70",
							isWatch ? "bg-warning-soft" : "bg-accent-soft",
						)}
					>
						{isWatch ? (
							<AlertTriangle size={18} color={colors.warning} />
						) : (
							<Flag size={18} color={colors.brand} />
						)}
						<Text className="flex-1 text-sm font-medium">{proposal}</Text>
						<ChevronRight size={18} color={colors.mutedForeground} />
					</Pressable>
				)}
				{due.length > 0 && (
					// Each row brings its own margin below
					<View className="-mb-3">
						{due.map((reminder) => (
							<DueReminderRow
								key={reminder.reminder.id}
								state={reminder}
								today={today}
							/>
						))}
					</View>
				)}

				{pathway.stages.length === 0 ? (
					<View className="items-center gap-3 rounded-card bg-surface p-6">
						<Text className="text-center text-muted">
							Ce programme n’a pas encore d’étape.
						</Text>
						<Button onPress={() => router.push(`/pathway-edit/${pathway.id}`)}>
							<Button.Icon icon={Plus} />
							<Button.Label>Ajouter une étape</Button.Label>
						</Button>
					</View>
				) : isStarted ? (
					<StageRail segments={overview.segments} />
				) : (
					<>
						<PathwayPreviewCard
							pathway={pathway}
							preview={pathwayPreview(pathway, {
								indicators: data.indicators.data ?? [],
								days: criteriaDays(data.programs.data ?? []),
							})}
							today={today}
						/>
						<StartPathway pathway={pathway} today={today} isOnPathway />
					</>
				)}

				<View className="overflow-hidden rounded-card bg-surface">
					{isStarted && state.startedOn && (
						<LinkRow
							isFirst
							title="Départ"
							detail={`Le ${shortDay(state.startedOn)} · changer ou remettre au départ`}
							onPress={() => setIsCorrecting(true)}
						/>
					)}
					<FoldRow
						isFirst={!isStarted}
						title="Rappels"
						detail={
							pathway.reminders.length === 0
								? "Aucun"
								: isStarted
									? plural(pathway.reminders.length, "rappel")
									: `${plural(pathway.reminders.length, "rappel")}, à partir du départ`
						}
					>
						<PathwayReminders
							pathway={pathway}
							startedOn={state.startedOn}
							today={today}
						/>
					</FoldRow>
					{history.length > 0 && (
						<FoldRow
							title="Historique"
							detail={`Ce qui s’est passé, ${stageWord(pathway.stages)} par ${stageWord(pathway.stages)}`}
						>
							<View className="gap-3">
								{history.map((transition) => (
									<View
										key={transition.id}
										className="flex-row items-center gap-3"
									>
										<Text className="flex-1 text-sm">
											{historyText(transition)}
										</Text>
										<Text className="text-sm text-muted">
											{shortDay(transition.effective_on)}
										</Text>
									</View>
								))}
							</View>
						</FoldRow>
					)}
					{others.length > 0 && (
						<LinkRow
							title="Mes autres programmes"
							detail={plural(others.length, "programme")}
							onPress={() => router.push("/pathways")}
						/>
					)}
					<FoldRow title="Copier pour Claude" detail="Un résumé à coller">
						<CopyForClaude />
					</FoldRow>
				</View>

				{!isMain && pathway.archived_at === null && (
					<Button
						variant="ghost"
						onPress={() =>
							setMain.mutate({
								id: pathway.id,
								orderedIds: current.map((item) => item.id),
							})
						}
						isPending={setMain.isPending}
					>
						<Button.Label>En faire mon programme principal</Button.Label>
					</Button>
				)}
			</Screen>

			<StartSheet
				pathway={pathway}
				isOpen={isCorrecting}
				today={today}
				onClose={() => setIsCorrecting(false)}
			/>
		</>
	);
}
