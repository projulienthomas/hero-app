import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import {
	AlertTriangle,
	ArrowRight,
	ChevronDown,
	ChevronRight,
	Flag,
	InfoIcon,
	Pencil,
	RotateCcw,
	Shuffle,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View, type ViewProps } from "react-native";

import { CriterionRow } from "@/components/criterion-row";
import { CuesSheet } from "@/components/cues-sheet";
import { NoteText } from "@/components/note-text";
import { ProgressRing } from "@/components/progress-ring";
import { Screen } from "@/components/screen";
import {
	TransitionSheet,
	type SheetRequest,
	type SheetResult,
} from "@/components/transition-sheet";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	milestoneCelebration,
	passageMilestone,
} from "@/lib/motivation/milestones";
import { dayKeyOf } from "@/lib/journal/dates";
import { cadenceText } from "@/lib/pathway/cadence";
import { ruleOnly, type CriterionResult } from "@/lib/pathway/criteria";
import {
	orText,
	plural,
	RULES_NOTICE,
	shortDay,
	stageSummaryText,
} from "@/lib/pathway/explain";
import { criteriaDays, sessionFacts } from "@/lib/pathway/model";
import { criterionMovements, overviewOf } from "@/lib/pathway/overview";
import {
	nextStage,
	orderedTransitions,
	transitionKind,
} from "@/lib/pathway/position";
import { snoozeUntil } from "@/lib/pathway/proposal";
import { adherence } from "@/lib/pathway/streaks";
import {
	useAddTransition,
	useConfirmCriterion,
	usePathwayData,
	useSnoozeStage,
	useUndoTransition,
} from "@/lib/queries/pathways";
import { withMovementSettings } from "@/lib/movement-settings";
import { hasCues } from "@/lib/program/cues";
import { slotDoseLine } from "@/lib/program/dose-text";
import { useMovementSettings } from "@/lib/queries/movements";
import { useProgramDays, type DayDetail } from "@/lib/queries/programs";
import type { TransitionKind } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

const KIND_LABELS: Record<TransitionKind, string> = {
	start: "Début",
	advance: "Passage",
	retreat: "Retour",
	jump: "Changement",
	finish: "Fin du parcours",
};

/** Subject of the undo confirmation, with its article */
const UNDO_SUBJECTS: Record<TransitionKind, string> = {
	start: "Le début",
	advance: "Le passage",
	retreat: "Le retour",
	jump: "Le changement",
	finish: "La fin du parcours",
};

type SheetAction =
	| { type: "transition"; proposed: boolean; reason: string | null }
	| { type: "confirm"; criterionId: string };

function Section(props: {
	title: string;
	subtitle?: string;
	children: ViewProps["children"];
}) {
	return (
		<View className="gap-1">
			<View className="gap-0.5 px-1 pb-1">
				<Text className="text-lg font-semibold">{props.title}</Text>
				{props.subtitle && (
					<Text className="text-sm text-muted">{props.subtitle}</Text>
				)}
			</View>
			{props.children}
		</View>
	);
}

// A stage of a pathway: where it stands, what the app proposes, each criterion with what it counts,
// the watch rules, the program days to do, the note and the history. Every change of stage is
// confirmed by the user, dated, and can be undone; any stage can be reached by hand.
export default function StageScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const data = usePathwayData(today);
	const addTransition = useAddTransition();
	const undoTransition = useUndoTransition();
	const confirmCriterion = useConfirmCriterion();
	const snoozeStage = useSnoozeStage();
	const movementSettings = useMovementSettings();
	const [sheet, setSheet] = useState<{
		request: SheetRequest;
		action: SheetAction;
	} | null>(null);
	// The days of « À faire pendant cette étape » opened to show their exercises
	const [openDays, setOpenDays] = useState<string[]>([]);
	const [cuesOf, setCuesOf] = useState<
		(DayDetail["slots"][number] & { dose: string }) | null
	>(null);

	const pathway = (data.pathways.data ?? []).find((item) =>
		item.stages.some((stage) => stage.id === params.id),
	);
	const stage = pathway?.stages.find((item) => item.id === params.id);
	// The exercises of the stage's days, with what each one asks
	const dayDetails = useProgramDays(stage?.day_ids ?? []);

	if (data.isLoading || data.error || !pathway || !stage) {
		return (
			<Screen
				state={{
					isLoading: data.isLoading,
					error: data.error
						? errorMessage(data.error, "Impossible de charger cette étape.")
						: "Cette étape n’existe plus.",
					onRetry: data.error ? data.refetch : undefined,
				}}
			/>
		);
	}

	const programDays = criteriaDays(data.programs.data ?? []);
	const facts = sessionFacts(data.sessions.data ?? []);
	const indicators = data.indicators.data ?? [];
	const journal = {
		today,
		indicators,
		entries: data.entries.data ?? [],
		sessions: facts,
		programDays,
		performances: data.performances,
	};
	const overview = overviewOf(pathway, journal, data.snoozes);
	const state = overview.state;
	const isCurrent = state.status === "active" && state.stageId === stage.id;
	const evaluation = isCurrent ? overview.evaluation : null;
	const proposal = isCurrent ? overview.proposal : null;
	const segment = overview.segments.find((item) => item.stageId === stage.id);
	const ordered = orderedTransitions(pathway.transitions, "9999-12-31");
	const last = ordered[ordered.length - 1] ?? null;
	const names = {
		indicators,
		days: programDays,
		movements: criterionMovements(pathway.criteria),
		rules: pathway.criteria,
	};
	const stageName = (id: string | null) =>
		id === null
			? "la fin du parcours"
			: `« ${pathway.stages.find((item) => item.id === id)?.name ?? "?"} »`;

	const ownCriteria = pathway.criteria.filter(
		(c) => c.stage_id === stage.id && c.role === "advance",
	);
	const ownGroups = pathway.groups.filter((g) => g.stage_id === stage.id);
	const watchCriteria = pathway.criteria.filter(
		(c) =>
			c.role === "watch" && (c.stage_id === stage.id || c.stage_id === null),
	);

	const openTransition = (input: {
		title: string;
		summary: string[];
		targetId?: string | null;
		choose: boolean;
		proposed: boolean;
		reason: string | null;
	}) => {
		Haptics.selectionAsync();
		setSheet({
			request: {
				key: randomUUID(),
				title: input.title,
				summary: input.summary,
				choices: input.choose
					? [
							...pathway.stages
								.filter((item) => item.id !== state.stageId)
								.map((item) => ({ id: item.id, name: item.name })),
							...(state.status === "active"
								? [{ id: null, name: "Fin du parcours" }]
								: []),
						]
					: undefined,
				targetId: input.targetId,
				minDay: last?.effective_on ?? null,
				confirmLabel: "Confirmer",
				choiceLabel: (choice) =>
					choice.id === null
						? "Terminer le parcours"
						: `Aller à « ${choice.name} »`,
				withNote: true,
			},
			action: {
				type: "transition",
				proposed: input.proposed,
				reason: input.reason,
			},
		});
	};

	const onSheetConfirm = (result: SheetResult) => {
		if (!sheet) return;
		const onError = (error: unknown) =>
			Alert.alert("Erreur", errorMessage(error, "Impossible d’enregistrer."));
		const onSuccess = () => {
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
			setSheet(null);
		};
		if (sheet.action.type === "confirm") {
			confirmCriterion.mutate(
				{ id: sheet.action.criterionId, confirmedOn: result.day },
				{ onSuccess, onError },
			);
			return;
		}
		const from = state.status === "active" ? state.stageId : null;
		const kind =
			state.status === "not_started" && result.targetId !== null
				? "start"
				: transitionKind(pathway.stages, from, result.targetId);
		// A stage passed or the pathway finished: a milestone, celebrated soberly
		const milestone = passageMilestone(pathway, {
			id: "",
			from_stage_id: from,
			to_stage_id: result.targetId,
			to_stage_name: null,
			kind,
			effective_on: result.day,
			created_at: new Date().toISOString(),
		});
		addTransition.mutate(
			{
				pathway_id: pathway.id,
				from_stage_id: from,
				to_stage_id: result.targetId,
				kind,
				effective_on: result.day,
				proposed: sheet.action.proposed,
				reason: sheet.action.reason,
				note: result.note,
			},
			{
				onSuccess: () => {
					onSuccess();
					if (milestone) {
						const alert = milestoneCelebration(milestone);
						Alert.alert(alert.title, alert.message);
					}
				},
				onError,
			},
		);
	};

	const confirmUndo = () => {
		if (!last) return;
		Alert.alert(
			"Annuler le dernier passage ?",
			`${UNDO_SUBJECTS[last.kind]} du ${shortDay(last.effective_on)}${last.to_stage_name ? ` ${last.kind === "start" ? "avec" : "vers"} « ${last.to_stage_name} »` : ""} ${last.kind === "finish" ? "sera retirée" : "sera retiré"} de l’historique.`,
			[
				{ text: "Garder", style: "cancel" },
				{
					text: "Annuler le passage",
					style: "destructive",
					onPress: () =>
						undoTransition.mutate(last.id, {
							onError: (error) =>
								Alert.alert(
									"Erreur",
									errorMessage(error, "Impossible d’annuler le passage."),
								),
						}),
				},
			],
		);
	};

	const renderRow = (result: CriterionResult) => (
		<CriterionRow
			key={result.criterion.id}
			result={result}
			evaluated={evaluation !== null}
			isPending={confirmCriterion.isPending}
			onConfirm={() =>
				setSheet({
					request: {
						key: randomUUID(),
						title: "Confirmer",
						summary: [result.criterion.label ?? ""],
						minDay: state.enteredOn,
						confirmLabel: "Confirmer",
						withNote: false,
					},
					action: { type: "confirm", criterionId: result.criterion.id },
				})
			}
			onCancelConfirm={() =>
				confirmCriterion.mutate({
					id: result.criterion.id,
					confirmedOn: null,
				})
			}
		/>
	);

	// Status line of the header
	let status: string;
	if (isCurrent && state.enteredOn) {
		status = `En cours depuis le ${shortDay(state.enteredOn)} · jour ${state.daysInStage}`;
	} else if (segment?.state === "past") {
		status = `Passée · ${plural(segment.days ?? 0, "jour")}${segment.visits > 1 ? ` en ${segment.visits} fois` : ""}`;
	} else if (segment?.state === "skipped") {
		status = "Non parcourue";
	} else {
		status = "À venir";
	}

	const daysOfStage = programDays.filter((day) =>
		stage.day_ids.includes(day.id),
	);
	const history = ordered.filter(
		(transition) =>
			transition.to_stage_id === stage.id ||
			transition.from_stage_id === stage.id,
	);
	const next = nextStage(pathway.stages, stage.id);
	const evaluatedWatch =
		evaluation?.watch ?? watchCriteria.map((c) => ruleOnly(c, names));

	return (
		<>
			{/* The header keeps the layout's title: the stage's name is the first heading below */}
			<Screen contentContainerClassName="gap-6">
				<View className="flex-row items-center gap-4">
					{isCurrent && evaluation && evaluation.total > 0 ? (
						<ProgressRing
							value={evaluation.met}
							segments={evaluation.total}
							size={64}
							strokeWidth={6}
							accessibilityLabel={stageSummaryText(
								evaluation.met,
								evaluation.total,
							)}
						>
							{/* The ring keeps its size: its figures grow only a little */}
							<Text
								className="text-base font-semibold"
								maxFontSizeMultiplier={1.2}
							>
								{evaluation.met}/{evaluation.total}
							</Text>
						</ProgressRing>
					) : null}
					<View className="flex-1 gap-0.5">
						<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
							{pathway.name}
						</Text>
						<Text className="text-2xl font-semibold">{stage.name}</Text>
						<Text className="text-sm text-muted">{status}</Text>
						{stage.expected_days !== null && (
							<Text className="text-sm text-muted">
								{isCurrent && state.daysInStage !== null
									? `Jour ${state.daysInStage} sur environ ${stage.expected_days} (durée indicative)`
									: `Durée indicative : environ ${plural(stage.expected_days, "jour")}`}
							</Text>
						)}
					</View>
				</View>

				{proposal?.kind === "advance" && (
					<View className="gap-3 rounded-card bg-accent-soft p-4">
						<View className="flex-row items-center gap-2">
							<Flag size={18} color={colors.brand} />
							<Text className="flex-1 text-base font-semibold">
								Tous les critères sont remplis
							</Text>
						</View>
						<Text className="text-sm text-muted">
							Tu peux passer à{" "}
							{proposal.toStageId === null
								? "la fin du parcours"
								: stageName(proposal.toStageId)}{" "}
							quand tu le décides.
						</Text>
						<Button
							onPress={() =>
								openTransition({
									title:
										proposal.toStageId === null
											? "Terminer le parcours"
											: `Passer à ${stageName(proposal.toStageId)}`,
									summary: proposal.reasons,
									targetId: proposal.toStageId,
									choose: false,
									proposed: true,
									reason: proposal.reasons.join("\n"),
								})
							}
						>
							<ArrowRight size={16} color={colors.accentForeground} />
							<Button.Label>
								{proposal.toStageId === null
									? "Terminer le parcours"
									: `Passer à ${stageName(proposal.toStageId)}`}
							</Button.Label>
						</Button>
					</View>
				)}

				{proposal?.kind === "confirm_needed" && (
					<View className="gap-2 rounded-card bg-accent-soft p-4">
						<Text className="text-base font-semibold">
							Tout ce qui se mesure est rempli
						</Text>
						<Text className="text-sm text-muted">
							Reste à confirmer : {proposal.pending.join(" · ")}
						</Text>
					</View>
				)}

				{(proposal?.kind === "retreat" || proposal?.kind === "alert") && (
					<View className="gap-3 rounded-card bg-warning-soft p-4">
						<View className="flex-row items-center gap-2">
							<AlertTriangle size={18} color={colors.warning} />
							<Text className="flex-1 text-base font-semibold">
								Point de vigilance
							</Text>
						</View>
						{proposal.reasons.map((reason, index) => (
							<Text key={index} className="text-sm">
								« {reason} »
							</Text>
						))}
						<View className="flex-row flex-wrap gap-2">
							{proposal.kind === "retreat" && (
								<Button
									variant="secondary"
									onPress={() =>
										openTransition({
											title: `Revenir à ${stageName(proposal.toStageId)}`,
											summary: proposal.reasons,
											targetId: proposal.toStageId,
											choose: false,
											proposed: true,
											reason: proposal.reasons.join("\n"),
										})
									}
								>
									<RotateCcw size={15} color={colors.foreground} />
									<Button.Label>
										Revenir à {stageName(proposal.toStageId)}
									</Button.Label>
								</Button>
							)}
							<Button
								variant="ghost"
								onPress={() =>
									snoozeStage.mutate({
										stageId: stage.id,
										until: snoozeUntil(today),
									})
								}
							>
								<Button.Label>Plus tard</Button.Label>
							</Button>
						</View>
					</View>
				)}

				<Section
					title="Pour passer à la suite"
					subtitle={
						evaluation
							? evaluation.total > 0
								? stageSummaryText(evaluation.met, evaluation.total)
								: undefined
							: ownCriteria.length > 0
								? "Évalués quand l’étape sera en cours"
								: undefined
					}
				>
					<View className="rounded-card bg-surface px-4">
						{ownCriteria.length === 0 ? (
							<Text className="py-4 text-sm text-muted">
								Aucun critère : tu passes à l’étape suivante quand tu le
								décides.
							</Text>
						) : (
							<>
								{(
									evaluation?.advance ??
									ownCriteria
										.filter(
											(c) =>
												c.group_id === null ||
												!ownGroups.some((g) => g.id === c.group_id),
										)
										.map((c) => ruleOnly(c, names))
								).map(renderRow)}
								{ownGroups.map((group) => {
									const result = evaluation?.groups.find(
										(item) => item.group.id === group.id,
									);
									const rows =
										result?.results ??
										ownCriteria
											.filter((c) => c.group_id === group.id)
											.map((c) => ruleOnly(c, names));
									return (
										<View
											key={group.id}
											className="my-2 rounded-xl border border-border px-3 pt-2"
										>
											<View className="flex-row items-center justify-between gap-2">
												<Text className="flex-1 text-sm font-semibold">
													{group.label ??
														(group.min_met === 1 && rows.length > 1
															? "Un au choix"
															: `Au moins ${group.min_met} sur ${rows.length}`)}
												</Text>
												{result && (
													<Text
														className={
															result.status === "met"
																? "text-sm font-medium text-accent"
																: "text-sm text-muted"
														}
													>
														{result.text}
													</Text>
												)}
											</View>
											{!result && (
												<Text className="text-sm text-muted">
													{group.min_met === 1 && rows.length > 1
														? orText(rows.map((row) => row.rule))
														: `Au moins ${group.min_met} sur ${rows.length}`}
												</Text>
											)}
											{rows.map(renderRow)}
										</View>
									);
								})}
							</>
						)}
					</View>
				</Section>

				{evaluatedWatch.length > 0 && (
					<Section title="Points de vigilance">
						<View className="rounded-card bg-surface px-4">
							{evaluatedWatch.map((result) => (
								<CriterionRow
									key={result.criterion.id}
									result={result}
									evaluated={evaluation !== null}
								/>
							))}
						</View>
					</Section>
				)}

				{daysOfStage.length > 0 && (
					<Section title="À faire pendant cette étape">
						<View className="rounded-card bg-surface px-4">
							{daysOfStage.map((day, index) => {
								const rate =
									isCurrent && state.enteredOn
										? adherence(
												{ ...day, activeSince: null },
												facts,
												state.enteredOn,
												today,
											)
										: null;
								const detail = (dayDetails.data ?? []).find(
									(item) => item.id === day.id,
								);
								const isOpen = openDays.includes(day.id);
								const Chevron = isOpen ? ChevronDown : ChevronRight;
								return (
									<View
										key={day.id}
										className={cn(index > 0 && "border-t border-border")}
									>
										<Pressable
											onPress={() =>
												setOpenDays((current) =>
													isOpen
														? current.filter((id) => id !== day.id)
														: [...current, day.id],
												)
											}
											accessibilityRole="button"
											accessibilityState={{ expanded: isOpen }}
											accessibilityHint={
												isOpen ? "Masquer les exercices" : "Voir les exercices"
											}
											className="flex-row items-center gap-3 py-3"
										>
											<Chevron size={18} color={colors.mutedForeground} />
											<View className="flex-1">
												<Text className="text-base">{day.name}</Text>
												<Text className="text-sm text-muted">
													{cadenceText(day.cadence, day.count, day.minGapHours)}
													{detail?.execution_mode === "quick"
														? " · Routine express"
														: ""}
												</Text>
											</View>
											{rate && rate.expected > 0 && (
												<Text className="text-sm text-muted">
													{rate.done} sur {rate.expected}{" "}
													{rate.expected > 1 ? "prévues" : "prévue"}
												</Text>
											)}
										</Pressable>
										{isOpen && (
											<View className="gap-1 pb-3 pl-7">
												{!detail ? (
													<Text className="text-sm text-muted">
														{dayDetails.isLoading
															? "Chargement…"
															: "Exercices indisponibles."}
													</Text>
												) : detail.slots.length === 0 ? (
													<Text className="text-sm text-muted">
														Aucun exercice ce jour-là.
													</Text>
												) : (
													detail.slots.map((slot) => {
														const movement = withMovementSettings(
															slot.movement,
															movementSettings.data ?? new Map(),
														);
														const dose = slotDoseLine(slot, movement.measure, {
															unilateral: movement.unilateral,
														});
														return (
															<View
																key={slot.id}
																className="flex-row items-center gap-2"
															>
																<Pressable
																	onPress={() =>
																		router.push({
																			pathname: "/(protected)/movement/[id]",
																			params: { id: movement.id },
																		})
																	}
																	accessibilityRole="button"
																	accessibilityHint="Ouvrir la fiche de l’exercice"
																	className="flex-1 py-1.5"
																>
																	<Text className="text-base">
																		{movement.name}
																	</Text>
																	<Text className="text-sm text-muted">
																		{dose}
																	</Text>
																</Pressable>
																{hasCues(slot.cues, slot.note) && (
																	<Pressable
																		onPress={() => setCuesOf({ ...slot, dose })}
																		accessibilityRole="button"
																		accessibilityLabel={`Consignes de ${movement.name}`}
																		hitSlop={8}
																		className="p-1"
																	>
																		<InfoIcon size={18} color={colors.brand} />
																	</Pressable>
																)}
															</View>
														);
													})
												)}
											</View>
										)}
									</View>
								);
							})}
						</View>
					</Section>
				)}

				{stage.note ? (
					<Section title="Notes">
						<View className="rounded-card bg-surface p-4">
							<NoteText text={stage.note} />
						</View>
					</Section>
				) : null}

				{history.length > 0 && (
					<Section title="Historique">
						<View className="gap-3 rounded-card bg-surface p-4">
							{history.map((transition) => (
								<View key={transition.id} className="gap-0.5">
									<Text className="text-sm font-medium">
										{transition.to_stage_id === stage.id
											? `${KIND_LABELS[transition.kind]} : entrée le ${shortDay(transition.effective_on)}`
											: `Quittée le ${shortDay(transition.effective_on)} pour ${transition.to_stage_name ? `« ${transition.to_stage_name} »` : "la fin du parcours"}`}
										{transition.proposed ? " · proposé" : ""}
									</Text>
									{transition.reason ? (
										<Text className="text-xs text-muted">
											{transition.reason}
										</Text>
									) : null}
									{transition.note ? (
										<Text className="text-xs italic text-muted">
											{transition.note}
										</Text>
									) : null}
								</View>
							))}
						</View>
					</Section>
				)}

				<View className="gap-2">
					<Button
						variant="secondary"
						onPress={() =>
							openTransition({
								title:
									state.status === "not_started"
										? "Commencer le parcours"
										: "Changer d’étape",
								summary: [],
								targetId:
									state.status === "not_started"
										? stage.id
										: isCurrent
											? (next?.id ?? null)
											: stage.id,
								choose: true,
								proposed: false,
								reason: null,
							})
						}
					>
						<Shuffle size={16} color={colors.foreground} />
						<Button.Label>
							{state.status === "not_started"
								? "Commencer le parcours"
								: "Changer d’étape manuellement"}
						</Button.Label>
					</Button>
					{last && (
						<Button variant="ghost" onPress={confirmUndo}>
							<RotateCcw size={16} color={colors.foreground} />
							<Button.Label>Annuler le dernier passage</Button.Label>
						</Button>
					)}
					<Button
						variant="ghost"
						onPress={() => router.push(`/stage-edit/${stage.id}`)}
					>
						<Pencil size={16} color={colors.foreground} />
						<Button.Label>Modifier l’étape</Button.Label>
					</Button>
				</View>

				<Text className="px-2 text-center text-xs text-muted">
					{RULES_NOTICE}
				</Text>
			</Screen>

			<CuesSheet
				title={cuesOf?.movement.name ?? ""}
				slot={
					cuesOf
						? { cues: cuesOf.cues, note: cuesOf.note, dose: cuesOf.dose }
						: null
				}
				onClose={() => setCuesOf(null)}
			/>
			<TransitionSheet
				request={sheet?.request ?? null}
				today={today}
				isPending={addTransition.isPending || confirmCriterion.isPending}
				onConfirm={onSheetConfirm}
				onClose={() => setSheet(null)}
			/>
		</>
	);
}
