import { randomUUID } from "expo-crypto";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { AlertTriangle } from "lucide-react-native";
import { useState } from "react";
import { Alert, View } from "react-native";

import { CriterionRow } from "@/components/criterion-row";
import { Disclosure } from "@/components/disclosure";
import { NoteText } from "@/components/note-text";
import { Screen } from "@/components/screen";
import { SectionTitle } from "@/components/section-title";
import { SessionList } from "@/components/session-list";
import {
	TransitionSheet,
	type SheetRequest,
	type SheetResult,
} from "@/components/transition-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	milestoneCelebration,
	passageMilestone,
} from "@/lib/motivation/milestones";
import { dayKeyOf } from "@/lib/journal/dates";
import { ruleOnly, type CriterionResult } from "@/lib/pathway/criteria";
import { orText, RULES_NOTICE, shortDay } from "@/lib/pathway/explain";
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
import {
	conditionCount,
	conditionsText,
	dayNameInStage,
	placeText,
	stagePlaceText,
	stageTimeText,
	stageWords,
	toNextText,
} from "@/lib/plan/plan-tab";
import type { TransitionKind } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

const KIND_LABELS: Record<TransitionKind, string> = {
	start: "Début",
	advance: "Passage",
	retreat: "Retour",
	jump: "Changement",
	finish: "Fin du programme",
};

/** Subject of the undo confirmation, with its article */
const UNDO_SUBJECTS: Record<TransitionKind, string> = {
	start: "Le début",
	advance: "Le passage",
	retreat: "Le retour",
	jump: "Le changement",
	finish: "La fin du programme",
};

type SheetAction =
	| { type: "transition"; proposed: boolean; reason: string | null }
	| { type: "confirm"; criterionId: string };

// A stage of the program: where it stands and how long it lasts, what the app proposes, its sessions,
// and what is left before the next one in one sentence. The conditions one by one, the points to watch,
// the notes and the history open on a tap. Every change of stage is confirmed by the user, dated, and
// can be undone; any stage can be reached by hand.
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
	const [sheet, setSheet] = useState<{
		request: SheetRequest;
		action: SheetAction;
	} | null>(null);

	const pathway = (data.pathways.data ?? []).find((item) =>
		item.stages.some((stage) => stage.id === params.id),
	);
	const stage = pathway?.stages.find((item) => item.id === params.id);

	// The stage shows as soon as it is read, mostly at once from the tab's cache; what is counted from
	// the journal and the sessions follows
	const isLoading = data.pathways.isLoading || data.programs.isLoading;
	if (isLoading || data.error || !pathway || !stage) {
		return (
			<Screen
				state={{
					isLoading,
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
	const isCounted = isCurrent && !data.isLoading;
	const evaluation = isCounted ? overview.evaluation : null;
	const proposal = isCounted ? overview.proposal : null;
	const segment = overview.segments.find((item) => item.stageId === stage.id);
	const ordered = orderedTransitions(pathway.transitions, "9999-12-31");
	const last = ordered[ordered.length - 1] ?? null;
	const words = stageWords(pathway.stages);
	const names = {
		indicators,
		days: programDays,
		movements: criterionMovements(pathway.criteria),
		rules: pathway.criteria,
	};
	const stageName = (id: string | null) =>
		id === null
			? "la fin du programme"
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
								? [{ id: null, name: "Fin du programme" }]
								: []),
						]
					: undefined,
				targetId: input.targetId,
				minDay: last?.effective_on ?? null,
				confirmLabel: "Confirmer",
				choiceLabel: (choice) =>
					choice.id === null
						? "Terminer le programme"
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

	const sessions = programDays
		.filter((day) => stage.day_ids.includes(day.id))
		.map((day) => {
			const rate =
				isCurrent && state.enteredOn
					? adherence(
							{ ...day, activeSince: null },
							facts,
							state.enteredOn,
							today,
						)
					: null;
			return {
				day,
				label: dayNameInStage(day.name, stage.name),
				progress:
					rate && rate.expected > 0
						? `${rate.done} ${rate.done > 1 ? "faites" : "faite"} sur ${rate.expected} ${rate.expected > 1 ? "prévues" : "prévue"} depuis le début`
						: null,
			};
		});
	const history = ordered.filter(
		(transition) =>
			transition.to_stage_id === stage.id ||
			transition.from_stage_id === stage.id,
	);
	const next = nextStage(pathway.stages, stage.id);
	const hasTriggered =
		evaluation?.watch.some((result) => result.status === "met") ?? false;
	const evaluatedWatch =
		evaluation?.watch ?? watchCriteria.map((c) => ruleOnly(c, names));

	// Every condition, group by group: closed until asked for, or until one waits for the user
	const conditions = (
		<View className="pb-1">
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
		</View>
	);

	return (
		<>
			{/* « Phase » or « Étape », the word this program uses for its own stages */}
			<Stack.Screen options={{ headerTitle: words.title }} />
			<Screen contentContainerClassName="gap-6">
				<View className="gap-1 px-1">
					<Text className="text-sm text-muted">
						{isCurrent
							? placeText(pathway.stages, state)
							: stagePlaceText(pathway.stages, stage.id)}
					</Text>
					<Text className="text-2xl font-semibold" accessibilityRole="header">
						{stage.name}
					</Text>
					{segment && (
						<Text className="text-sm text-muted">
							{stageTimeText(segment, isCurrent ? state.daysInStage : null)}
						</Text>
					)}
				</View>

				{proposal?.kind === "advance" && (
					<View className="gap-3 rounded-card bg-accent-soft p-4">
						<Text className="text-base font-semibold">
							Toutes les conditions sont remplies
						</Text>
						<Text className="text-sm text-muted">
							Tu peux passer à{" "}
							{proposal.toStageId === null
								? "la fin du programme"
								: stageName(proposal.toStageId)}{" "}
							quand tu le décides.
						</Text>
						<Button
							onPress={() =>
								openTransition({
									title:
										proposal.toStageId === null
											? "Terminer le programme"
											: `Passer à ${stageName(proposal.toStageId)}`,
									summary: proposal.reasons,
									targetId: proposal.toStageId,
									choose: false,
									proposed: true,
									reason: proposal.reasons.join("\n"),
								})
							}
						>
							<Button.Label>
								{proposal.toStageId === null
									? "Terminer le programme"
									: `Passer à ${stageName(proposal.toStageId)}`}
							</Button.Label>
						</Button>
					</View>
				)}

				{proposal?.kind === "confirm_needed" && (
					<View className="gap-2 rounded-card bg-accent-soft p-4">
						<Text className="text-base font-semibold">
							Il ne reste qu’à confirmer
						</Text>
						<Text className="text-sm text-muted">
							{proposal.pending.join(" · ")}
						</Text>
					</View>
				)}

				{(proposal?.kind === "retreat" || proposal?.kind === "alert") && (
					<View className="gap-3 rounded-card bg-warning-soft p-4">
						<View className="flex-row items-center gap-2">
							<AlertTriangle size={18} color={colors.warningText} />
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

				{sessions.length > 0 && (
					<View className="gap-2">
						<SectionTitle
							title={isCurrent ? "Ce que tu fais" : "Au programme"}
						/>
						<View className="rounded-card bg-surface px-4">
							<SessionList items={sessions} />
						</View>
					</View>
				)}

				<View className="gap-3">
					{ownCriteria.length === 0 ? (
						<View className="gap-0.5 rounded-card bg-surface p-4">
							<Text className="text-base font-medium">
								Pour passer à la suite
							</Text>
							<Text className="text-sm text-muted">
								{toNextText({ met: 0, total: 0, proposal: null })}
							</Text>
						</View>
					) : (
						<Disclosure
							// Opens by itself when a confirmation is all that is left
							key={`${stage.id}:${proposal?.kind === "confirm_needed"}`}
							title="Pour passer à la suite"
							subtitle={
								evaluation
									? toNextText({
											met: evaluation.met,
											total: evaluation.total,
											proposal,
										})
									: conditionsText(
											conditionCount(
												pathway.criteria,
												pathway.groups,
												stage.id,
											),
										)
							}
							isInitiallyOpen={proposal?.kind === "confirm_needed"}
						>
							{conditions}
						</Disclosure>
					)}

					{evaluatedWatch.length > 0 && (
						<Disclosure
							title="À surveiller"
							subtitle={
								hasTriggered
									? "Un point demande ton attention"
									: evaluation
										? "Rien à signaler"
										: `${evaluatedWatch.length} ${evaluatedWatch.length > 1 ? "points" : "point"}`
							}
						>
							{evaluatedWatch.map((result) => (
								<CriterionRow
									key={result.criterion.id}
									result={result}
									evaluated={evaluation !== null}
								/>
							))}
						</Disclosure>
					)}

					{stage.note ? (
						<Disclosure title="Notes">
							<View className="py-4">
								<NoteText text={stage.note} />
							</View>
						</Disclosure>
					) : null}

					{history.length > 0 && (
						<Disclosure title="Historique">
							<View className="gap-3 py-4">
								{history.map((transition) => (
									<View key={transition.id} className="gap-0.5">
										<Text className="text-sm font-medium">
											{transition.to_stage_id === stage.id
												? `${KIND_LABELS[transition.kind]} : entrée le ${shortDay(transition.effective_on)}`
												: `Quittée le ${shortDay(transition.effective_on)} pour ${transition.to_stage_name ? `« ${transition.to_stage_name} »` : "la fin du programme"}`}
											{transition.proposed ? " · proposé" : ""}
										</Text>
										{transition.reason ? (
											<Text className="text-sm text-muted">
												{transition.reason}
											</Text>
										) : null}
										{transition.note ? (
											<Text className="text-sm italic text-muted">
												{transition.note}
											</Text>
										) : null}
									</View>
								))}
							</View>
						</Disclosure>
					)}

					<Disclosure title={`Modifier cette ${words.one}`}>
						<View className="items-start gap-1 py-2">
							{/* Nothing starts before the whole program was in view: its screen holds the start */}
							{state.status === "not_started" ? (
								<Button
									variant="ghost"
									onPress={() => router.push(`/pathway/${pathway.id}`)}
								>
									<Button.Label>Voir le programme pour commencer</Button.Label>
								</Button>
							) : (
								<Button
									variant="ghost"
									onPress={() =>
										openTransition({
											title: `Changer ${words.of}`,
											summary: [],
											targetId: isCurrent ? (next?.id ?? null) : stage.id,
											choose: true,
											proposed: false,
											reason: null,
										})
									}
								>
									<Button.Label>{`Changer ${words.of}`}</Button.Label>
								</Button>
							)}
							{last && (
								<Button variant="ghost" onPress={confirmUndo}>
									<Button.Label>Annuler le dernier passage</Button.Label>
								</Button>
							)}
							<Button
								variant="ghost"
								onPress={() => router.push(`/stage-edit/${stage.id}`)}
							>
								<Button.Label>Écrire ses séances et conditions</Button.Label>
							</Button>
						</View>
					</Disclosure>
				</View>

				<Text className="px-2 text-center text-xs text-muted">
					{RULES_NOTICE}
				</Text>
			</Screen>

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
