import { randomUUID } from "expo-crypto";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import {
	AlertTriangle,
	Check,
	ChevronRight,
	Flag,
	Play,
	Plus,
	RotateCcw,
	Star,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { CopyForClaude } from "@/components/copy-for-claude";
import { PathwayReminders } from "@/components/pathway-reminders";
import { positionText } from "@/components/pathway-summary";
import { PathwayTimeline, StageDots } from "@/components/pathway-timeline";
import { ProgressRing } from "@/components/progress-ring";
import { Screen } from "@/components/screen";
import {
	TransitionSheet,
	type SheetRequest,
	type SheetResult,
} from "@/components/transition-sheet";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { plural, shortDay, stageSummaryText } from "@/lib/pathway/explain";
import { criteriaDays, sessionFacts, type DayKey } from "@/lib/pathway/model";
import {
	currentPathways,
	overviewOf,
	pathwayFigures,
	type PathwayOverview,
} from "@/lib/pathway/overview";
import {
	orderedTransitions,
	type TimelineSegment,
} from "@/lib/pathway/position";
import {
	useAddTransition,
	usePathwayData,
	useSetMainPathway,
} from "@/lib/queries/pathways";
import type { PathwayDetail, TransitionRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The ring of the current stage's criteria
const RING_SIZE = 44;
const RING_STROKE = 5;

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
		<View
			className={cn(
				"h-6 w-6 rounded-full border-2 bg-background",
				props.state === "skipped" ? "border-default" : "border-border",
			)}
		/>
	);
}

// What a stage's row says about its dates
function stageLines(
	segment: TimelineSegment,
	overview: PathwayOverview,
): string[] {
	if (segment.state === "current") {
		const lines = [
			`Depuis le ${shortDay(segment.periods[segment.periods.length - 1].from)} · jour ${overview.state.daysInStage}${segment.expectedDays !== null ? ` sur environ ${segment.expectedDays}` : ""}`,
		];
		const evaluation = overview.evaluation;
		if (evaluation && evaluation.total > 0) {
			lines.push(stageSummaryText(evaluation.met, evaluation.total));
		}
		return lines;
	}
	if (segment.state === "past") {
		return segment.periods.map(
			(period, index) =>
				`${index > 0 ? "Puis " : ""}${shortDay(period.from)} → ${period.to ? shortDay(period.to) : "…"} · ${plural(period.days, "jour")}`,
		);
	}
	if (segment.state === "skipped") return ["Non parcourue"];
	return [
		segment.expectedDays !== null
			? `Environ ${plural(segment.expectedDays, "jour")}`
			: "Durée libre",
	];
}

// A milestone of the history in words
function milestoneText(transition: TransitionRow) {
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
			return "Parcours terminé";
	}
}

// The whole pathway at a glance: how long it has run, every stage on a bar sized by its real days, each
// stage with its dates and where the current one stands, the parallel pathways, and the dated
// milestones. Everything opens a stage; starting is confirmed and dated by the user.
export default function PathwayScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const data = usePathwayData(today);
	const addTransition = useAddTransition();
	const setMain = useSetMainPathway();
	const [sheet, setSheet] = useState<{
		request: SheetRequest;
		pathway: PathwayDetail;
	} | null>(null);

	const all = data.pathways.data ?? [];
	const pathway = all.find((item) => item.id === params.id);

	if (data.isLoading || data.error || !pathway) {
		return (
			<Screen
				state={{
					isLoading: data.isLoading,
					error: data.error
						? errorMessage(data.error, "Impossible de charger ce parcours.")
						: "Ce parcours n’existe plus.",
					onRetry: data.error ? data.refetch : undefined,
				}}
			/>
		);
	}

	const journal = {
		today,
		indicators: data.indicators.data ?? [],
		entries: data.entries.data ?? [],
		sessions: sessionFacts(data.sessions.data ?? []),
		programDays: criteriaDays(data.programs.data ?? []),
		performances: data.performances,
	};
	const overview = overviewOf(pathway, journal, data.snoozes);
	const state = overview.state;
	const figures = pathwayFigures(pathway, state, today);
	const current = currentPathways(all);
	const isMain = current[0]?.id === pathway.id;
	const others = current.filter((item) => item.id !== pathway.id);
	const milestones = [
		...orderedTransitions(pathway.transitions, today),
	].reverse();
	const currentIndex = pathway.stages.findIndex(
		(stage) => stage.id === state.stageId,
	);
	const currentStage = currentIndex >= 0 ? pathway.stages[currentIndex] : null;
	const proposal = overview.proposal;

	const openStart = (target: PathwayDetail) => {
		Haptics.selectionAsync();
		setSheet({
			pathway: target,
			request: {
				key: randomUUID(),
				title: `Commencer « ${target.name} »`,
				summary: [],
				choices: target.stages.map((stage) => ({
					id: stage.id,
					name: stage.name,
				})),
				targetId: target.stages[0]?.id,
				minDay: null,
				confirmLabel: "Commencer",
				choiceLabel: (choice) => `Commencer à « ${choice.name} »`,
				withNote: true,
			},
		});
	};

	const onConfirm = (result: SheetResult) => {
		if (!sheet || result.targetId === null) return;
		addTransition.mutate(
			{
				pathway_id: sheet.pathway.id,
				from_stage_id: null,
				to_stage_id: result.targetId,
				kind: "start",
				effective_on: result.day as DayKey,
				proposed: false,
				reason: null,
				note: result.note,
			},
			{
				onSuccess: () => {
					Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
					setSheet(null);
				},
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible de commencer le parcours."),
					),
			},
		);
	};

	const headline =
		state.status === "not_started"
			? "Pas encore commencé"
			: state.status === "finished" && state.finishedOn
				? `Parcours terminé le ${shortDay(state.finishedOn)}`
				: `Jour ${figures.day}`;
	const subline = [
		state.startedOn && state.status === "active"
			? `commencé le ${shortDay(state.startedOn)}`
			: null,
		state.status === "finished" && figures.day !== null
			? `en ${plural(figures.day, "jour")}`
			: null,
		figures.expectedTotal !== null
			? `durée indicative totale ${figures.expectedTotal} j`
			: null,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<>
			{/* The header keeps the layout's title: the pathway's name is the first heading below */}
			<Stack.Screen
				options={{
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
			<Screen contentContainerClassName="gap-6">
				<Text className="text-2xl font-semibold">{pathway.name}</Text>
				<View className="gap-4 rounded-card bg-surface p-4">
					<View className="gap-0.5">
						<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
							{pathway.archived_at
								? "Archivé"
								: isMain
									? "Parcours principal"
									: "Piste"}
						</Text>
						<Text className="text-3xl font-semibold">{headline}</Text>
						{subline !== "" && (
							<Text className="text-sm text-muted">{subline}</Text>
						)}
					</View>

					{pathway.stages.length > 0 && (
						<PathwayTimeline segments={overview.segments} />
					)}

					{state.status === "active" && (
						<Pressable
							onPress={() =>
								currentStage && router.push(`/stage/${currentStage.id}`)
							}
							accessibilityRole="button"
							className="flex-row items-center gap-3 rounded-xl bg-default p-3 active:opacity-70"
						>
							{overview.evaluation && overview.evaluation.total > 0 ? (
								<ProgressRing
									value={overview.evaluation.met}
									segments={overview.evaluation.total}
									size={RING_SIZE}
									strokeWidth={RING_STROKE}
								>
									{/* The ring keeps its size: its figures grow only a little, and shrink to stay
									    inside it ("10/12"). VoiceOver reads the criteria met in words, below. */}
									<Text
										className="text-xs font-semibold"
										maxFontSizeMultiplier={1.2}
										numberOfLines={1}
										adjustsFontSizeToFit
										style={{ maxWidth: RING_SIZE - 2 * RING_STROKE - 8 }}
										accessibilityElementsHidden
										importantForAccessibility="no-hide-descendants"
									>
										{overview.evaluation.met}/{overview.evaluation.total}
									</Text>
								</ProgressRing>
							) : (
								<View className="h-11 w-11 items-center justify-center rounded-full bg-accent-soft">
									<Flag size={18} color={colors.brand} />
								</View>
							)}
							<View className="flex-1">
								<Text className="text-xs text-muted">
									{positionText({ pathway, overview })}
								</Text>
								<Text className="text-base font-semibold" numberOfLines={1}>
									{state.stageName ?? "Étape supprimée"}
								</Text>
								<Text className="text-sm text-muted">
									Jour {state.daysInStage}
									{currentStage?.expected_days
										? ` sur environ ${currentStage.expected_days}`
										: ""}
									{overview.evaluation && overview.evaluation.total > 0
										? ` · ${stageSummaryText(overview.evaluation.met, overview.evaluation.total)}`
										: ""}
								</Text>
							</View>
							<ChevronRight size={18} color={colors.mutedForeground} />
						</Pressable>
					)}

					{proposal && currentStage && (
						<Pressable
							onPress={() => router.push(`/stage/${currentStage.id}`)}
							accessibilityRole="button"
							className={cn(
								"flex-row items-center gap-3 rounded-xl p-3 active:opacity-70",
								proposal.kind === "retreat" || proposal.kind === "alert"
									? "bg-warning-soft"
									: "bg-accent-soft",
							)}
						>
							{proposal.kind === "retreat" || proposal.kind === "alert" ? (
								<AlertTriangle size={18} color={colors.warning} />
							) : (
								<Flag size={18} color={colors.brand} />
							)}
							<Text className="flex-1 text-sm font-medium">
								{proposal.kind === "advance"
									? "Tous les critères sont remplis : passage proposé"
									: proposal.kind === "confirm_needed"
										? `Reste à confirmer : ${proposal.pending.join(" · ")}`
										: `Point de vigilance : « ${proposal.reasons[0]} »`}
							</Text>
							<ChevronRight size={18} color={colors.mutedForeground} />
						</Pressable>
					)}

					{state.status === "not_started" && pathway.stages.length > 0 && (
						<Button onPress={() => openStart(pathway)}>
							<Play
								size={14}
								color={colors.accentForeground}
								fill={colors.accentForeground}
							/>
							<Button.Label>Commencer</Button.Label>
						</Button>
					)}
				</View>

				{pathway.stages.length === 0 ? (
					<View className="items-center gap-3 rounded-card bg-surface p-6">
						<Text className="text-center text-muted">
							Ce parcours n’a pas encore d’étape.
						</Text>
						<Button
							variant="secondary"
							onPress={() => router.push(`/pathway-edit/${pathway.id}`)}
						>
							<Plus size={16} color={colors.foreground} />
							<Button.Label>Ajoute une première étape</Button.Label>
						</Button>
					</View>
				) : (
					<View className="gap-1">
						<Text className="px-1 pb-1 text-lg font-semibold">Étapes</Text>
						<View className="rounded-card bg-surface px-4 py-2">
							{overview.segments.map((segment, index) => {
								const lines = stageLines(segment, overview);
								const lastRow = index === overview.segments.length - 1;
								return (
									<Pressable
										key={segment.stageId}
										onPress={() => router.push(`/stage/${segment.stageId}`)}
										accessibilityRole="button"
										className="flex-row gap-3 active:opacity-70"
									>
										<View className="items-center pt-3">
											<RailDot state={segment.state} />
											{!lastRow && (
												<View
													className={cn(
														"w-0.5 flex-1",
														segment.state === "past"
															? "bg-accent"
															: "bg-border",
													)}
												/>
											)}
										</View>
										<View
											className={cn(
												"flex-1 flex-row items-center gap-2 py-3",
												!lastRow && "border-b border-border",
											)}
										>
											<View className="flex-1 gap-0.5">
												<Text
													className={cn(
														"text-base",
														segment.state === "current"
															? "font-semibold"
															: "font-medium",
														segment.state === "skipped" && "text-muted",
													)}
												>
													{segment.name}
												</Text>
												{lines.map((line, lineIndex) => (
													<Text
														key={lineIndex}
														className={cn(
															"text-sm",
															segment.state === "current" && lineIndex === 1
																? "text-accent"
																: "text-muted",
														)}
													>
														{line}
													</Text>
												))}
											</View>
											<ChevronRight size={16} color={colors.mutedForeground} />
										</View>
									</Pressable>
								);
							})}
						</View>
					</View>
				)}

				{others.length > 0 && (
					<View className="gap-1">
						<Text className="px-1 pb-1 text-lg font-semibold">
							{isMain ? "Pistes en parallèle" : "Autres parcours"}
						</Text>
						<View className="gap-2">
							{others.map((other) => {
								const otherOverview = overviewOf(other, journal, data.snoozes);
								return (
									<Pressable
										key={other.id}
										onPress={() => router.push(`/pathway/${other.id}`)}
										accessibilityRole="button"
										className="gap-2 rounded-card bg-surface p-4 active:opacity-70"
									>
										<View className="flex-row items-center gap-2">
											<Text
												className="flex-1 text-base font-semibold"
												numberOfLines={1}
											>
												{other.name}
											</Text>
											<Text className="text-sm text-muted">
												{positionText({
													pathway: other,
													overview: otherOverview,
												})}
											</Text>
										</View>
										<StageDots segments={otherOverview.segments} />
										{otherOverview.state.status === "not_started" &&
											other.stages.length > 0 && (
												<View className="flex-row">
													<Button
														size="sm"
														variant="secondary"
														onPress={() => openStart(other)}
													>
														<Play size={12} color={colors.foreground} />
														<Button.Label>Commencer</Button.Label>
													</Button>
												</View>
											)}
									</Pressable>
								);
							})}
						</View>
					</View>
				)}

				<PathwayReminders
					pathway={pathway}
					startedOn={state.startedOn}
					today={today}
				/>

				{milestones.length > 0 && (
					<View className="gap-1">
						<Text className="px-1 pb-1 text-lg font-semibold">Jalons</Text>
						<View className="gap-3 rounded-card bg-surface p-4">
							{milestones.map((transition) => (
								<View
									key={transition.id}
									className="flex-row items-center gap-3"
								>
									<View
										className={cn(
											"h-7 w-7 items-center justify-center rounded-full",
											transition.kind === "retreat"
												? "bg-default"
												: "bg-accent-soft",
										)}
									>
										{transition.kind === "retreat" ? (
											<RotateCcw size={13} color={colors.mutedForeground} />
										) : (
											<Flag size={13} color={colors.brand} />
										)}
									</View>
									<Text className="flex-1 text-sm">
										{milestoneText(transition)}
									</Text>
									<Text className="text-sm text-muted">
										{shortDay(transition.effective_on)}
									</Text>
								</View>
							))}
						</View>
					</View>
				)}

				{!isMain && pathway.archived_at === null && (
					<Button
						variant="ghost"
						onPress={() =>
							setMain.mutate({
								id: pathway.id,
								orderedIds: current.map((item) => item.id),
							})
						}
						isDisabled={setMain.isPending}
					>
						<Star size={16} color={colors.foreground} />
						<Button.Label>En faire le parcours principal</Button.Label>
					</Button>
				)}

				<CopyForClaude />
			</Screen>

			<TransitionSheet
				request={sheet?.request ?? null}
				today={today}
				isPending={addTransition.isPending}
				onConfirm={onConfirm}
				onClose={() => setSheet(null)}
			/>
		</>
	);
}
