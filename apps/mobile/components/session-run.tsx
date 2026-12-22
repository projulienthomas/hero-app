import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import {
	Keyboard,
	Pressable,
	useWindowDimensions,
	View,
	type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FeelSheet } from "@/components/feel-sheet";
import { FormError } from "@/components/form-error";
import { NumberStepper } from "@/components/number-stepper";
import { QuickEntrySheet } from "@/components/quick-entry-sheet";
import { RestPanel } from "@/components/rest-panel";
import { Screen, SCREEN_CONTENT, ScreenMessage } from "@/components/screen";
import { SessionEnd } from "@/components/session-end";
import { SessionOutline } from "@/components/session-outline";
import {
	BeginButton,
	SessionPlace,
	SessionPreview,
	SessionPreviewSkeleton,
} from "@/components/session-preview";
import { SessionStep } from "@/components/session-step";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { formatNumber } from "@/lib/journal/values";
import {
	COUNT_MAX_LENGTH,
	countProblem,
	LOAD_MAX_LENGTH,
	loadProblem,
	parseSetNumber,
} from "@/lib/logged-sets";
import { DEFAULT_INCREMENT } from "@/lib/progression/engine";
import { hasNoLoad } from "@/lib/queries/types";
import { currentIndex, hasWork } from "@/lib/session/draft";
import { feelText } from "@/lib/session/feel";
import { restPhase } from "@/lib/session/rest";
import { proposedCount } from "@/lib/session/session-text";
import type { QueueStep } from "@/lib/session/set-queue";
import { readTolerance } from "@/lib/session/tolerance";
import {
	useGuidedSession,
	type GuidedSession,
} from "@/lib/session/use-guided-session";
import { cn } from "@/lib/utils";

// "12,5" and "12.5" are both accepted, like every set form; empty or unreadable input is null
function parseNumber(value: string): number | null {
	if (value.trim() === "") return null;
	const parsed = parseSetNumber(value);
	return Number.isNaN(parsed) ? null : parsed;
}

const sentence = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

// The actions of the screen, always at the thumb: fixed under the content, above the keyboard
function ActionBar(props: { children: ViewProps["children"] }) {
	const insets = useSafeAreaInsets();
	return (
		<View
			className="border-t border-border bg-background px-5 pt-3"
			style={{ paddingBottom: Math.max(insets.bottom, 12) }}
		>
			<View className={cn(SCREEN_CONTENT, "gap-3")}>{props.children}</View>
		</View>
	);
}

// The set in progress of a guided session: its load and its reps, already filled with what is asked, and
// the button that records them. Mounted anew for each set.
function SetActions(props: {
	guided: GuidedSession;
	step: QueueStep;
	index: number;
	/** Back to the end of the session, when a set is being corrected */
	onCancel: (() => void) | null;
	onDone: () => void;
}) {
	const isWide = useWindowDimensions().fontScale >= 1.4;
	const { guided, step, index } = props;
	const draft = guided.draft;
	const movement = guided.movementOf(step);
	const noLoad = movement ? hasNoLoad(movement) : false;
	const isLevel = guided.isLevel(step);
	const isTimed = step.measure === "duration";
	const target = guided.targetOf(step);
	const last = guided.lastOf(step);
	const prescription =
		step.kind === "working"
			? (guided.slotOf(step)?.set_prescriptions[step.setIndex] ?? null)
			: null;

	// What was logged, else the target, else the load of the slot's previous set in this session
	const logged = draft?.sets[step.key];
	const previous = guided.queue
		.slice(0, index)
		.reverse()
		.find((s) => s.slotId === step.slotId && draft?.sets[s.key]);
	const load =
		logged?.weight ??
		target?.weight ??
		(previous ? (draft?.sets[previous.key].weight ?? null) : null);
	const count =
		logged?.reps ??
		proposedCount(
			target,
			prescription,
			last?.sets[step.setIndex]?.count ?? null,
		);

	// null until typed: the proposal follows the targets, which may arrive after the exercise
	const [typedLoad, setTypedLoad] = useState<string | null>(null);
	const [typedCount, setTypedCount] = useState<string | null>(null);
	const [problem, setProblem] = useState<{
		field: "weight" | "reps";
		message: string;
	} | null>(null);
	const weight = typedLoad ?? (load === null ? "" : formatNumber(load));
	const reps = typedCount ?? (count === null ? "" : String(count));

	const save = () => {
		const w = noLoad ? 0 : parseNumber(weight);
		const r = parseNumber(reps);
		const loadIssue = w === null ? "Indique la charge." : loadProblem(w);
		const countIssue =
			r === null
				? isTimed
					? "Indique la durée en secondes."
					: "Indique le nombre de reps."
				: countProblem(r, step.measure, true);
		if (loadIssue || countIssue) {
			setProblem(
				loadIssue
					? { field: "weight", message: sentence(loadIssue) }
					: { field: "reps", message: sentence(countIssue ?? "") },
			);
			return;
		}
		Keyboard.dismiss();
		Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		guided.complete(index, {
			weight: w ?? 0,
			reps: r ?? 0,
			holdSeconds: prescription?.hold_seconds ?? null,
		});
		props.onDone();
	};

	return (
		<>
			<View className={cn("gap-3", !isWide && "flex-row")}>
				{!noLoad && (
					<NumberStepper
						isWide={isWide}
						label={isLevel ? "Niveau d’élastique" : "Charge (kg)"}
						accessibilityLabel={
							isLevel ? "Niveau d’élastique" : "Charge en kilos"
						}
						value={weight}
						onChange={(value) => {
							setTypedLoad(value);
							setProblem(null);
						}}
						step={isLevel ? 1 : (movement?.increment_kg ?? DEFAULT_INCREMENT)}
						maxLength={LOAD_MAX_LENGTH}
						isDecimal
						isInvalid={problem?.field === "weight"}
					/>
				)}
				<NumberStepper
					isWide={isWide}
					label={isTimed ? "Durée (s)" : "Reps"}
					accessibilityLabel={isTimed ? "Durée en secondes" : "Répétitions"}
					value={reps}
					onChange={(value) => {
						setTypedCount(value);
						setProblem(null);
					}}
					step={isTimed ? 5 : 1}
					maxLength={COUNT_MAX_LENGTH}
					isInvalid={problem?.field === "reps"}
				/>
			</View>
			<FormError message={problem?.message} />
			<Button onPress={save}>
				<Button.Label>
					{logged ? "Corriger la série" : "Série faite"}
				</Button.Label>
			</Button>
			<SecondaryAction
				label={props.onCancel ? "Annuler" : "Passer cette série"}
				onPress={props.onCancel ?? (() => guided.skip(index))}
			/>
		</>
	);
}

function SecondaryAction(props: { label: string; onPress: () => void }) {
	return (
		<Pressable
			onPress={() => {
				Keyboard.dismiss();
				props.onPress();
			}}
			accessibilityRole="button"
			className="min-h-11 items-center justify-center active:opacity-60"
		>
			<Text className="text-muted">{props.label}</Text>
		</Pressable>
	);
}

// The exercise in progress of a « Routine express »: done as asked in one tap, or with what changed
function QuickActions(props: {
	guided: GuidedSession;
	step: QueueStep;
	index: number;
	onCancel: (() => void) | null;
}) {
	const { guided, step, index } = props;
	const [isEditing, setIsEditing] = useState(false);
	const movement = guided.movementOf(step);
	const entry = guided.entryOf(step.slotId);
	const exercise = guided.draft?.exercises[step.slotId];
	// Taken back while the server does not have it; after that, only corrected
	const canUndo = exercise !== undefined && exercise.sentRevision === null;
	const isOnly = guided.queue.length === 1;
	return (
		<>
			<Button
				onPress={() => {
					Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
					guided.completeQuick(index);
				}}
			>
				<Button.Label>C’est fait</Button.Label>
			</Button>
			<View className="flex-row flex-wrap justify-center gap-x-6">
				<SecondaryAction
					label="J’ai fait autrement"
					onPress={() => setIsEditing(true)}
				/>
				{props.onCancel ? (
					<SecondaryAction label="Annuler" onPress={props.onCancel} />
				) : canUndo ? (
					<SecondaryAction
						label="Pas fait"
						onPress={() => guided.undo(index)}
					/>
				) : !isOnly && !exercise ? (
					<SecondaryAction label="Passer" onPress={() => guided.skip(index)} />
				) : null}
			</View>
			<QuickEntrySheet
				exercise={isEditing && movement && entry ? { movement, entry } : null}
				onSave={(changed) => {
					setIsEditing(false);
					guided.completeQuick(index, changed);
				}}
				onClose={() => setIsEditing(false)}
			/>
		</>
	);
}

// The screen stays on during the exercises only
function KeepAwake() {
	useKeepAwake();
	return null;
}

// A session from the look at it to its end, on one screen (ADR-0002): what it holds, then its exercises
// one at a time, then « Séance terminée ». Nothing is written before the first set, nothing waits for
// the network, and leaving at any time keeps what was done.
export function SessionRun(props: { sessionId: string }) {
	const router = useRouter();
	const guided = useGuidedSession(props.sessionId);
	const { fontScale } = useWindowDimensions();
	// With a very large text the actions no longer fit under the exercise: they follow it, in its scroll
	const isInline = fontScale > 1.6;
	// The slot of a guided session that just ended: its feel can be noted during the rest
	const [feelSlotId, setFeelSlotId] = useState<string | null>(null);
	const [isFeelOpen, setIsFeelOpen] = useState(false);

	const leave = () => {
		if (router.canGoBack()) router.back();
		else router.dismissTo("/(protected)/(tabs)/(home)");
	};
	const title = <Stack.Screen options={{ headerTitle: "" }} />;

	if (guided.isGone) {
		return (
			<>
				{title}
				<ScreenMessage
					message="Cette séance n’existe plus : elle a été supprimée."
					action={{ label: "Revenir", onPress: leave }}
				/>
			</>
		);
	}
	if (guided.isUnavailable) {
		return (
			<>
				{title}
				<ScreenMessage
					message="Cette séance n’a pas encore été chargée sur le téléphone. Retrouve du réseau pour l’ouvrir : ce que tu as déjà fait reste enregistré ici."
					action={{ label: "Réessayer", onPress: guided.reload }}
				/>
			</>
		);
	}
	const draft = guided.draft;
	if (guided.isLoading || !draft) {
		return (
			<>
				{title}
				<Screen>
					<SessionPreviewSkeleton name={guided.name} />
				</Screen>
			</>
		);
	}
	if (guided.isDone) {
		return (
			<>
				{title}
				<ScreenMessage
					message="Cette séance est terminée."
					action={{ label: "Revenir", onPress: leave }}
				/>
			</>
		);
	}
	if (!guided.day || guided.queue.length === 0) {
		return (
			<>
				{title}
				<ScreenMessage
					message="Il n’y a pas encore d’exercice dans cette séance. Ajoute-les dans le programme."
					action={{ label: "Revenir", onPress: leave }}
				/>
			</>
		);
	}

	// Over, unless a set is being corrected (it is then the current step)
	if (draft.finishedAt && draft.stepKey === null) {
		return (
			<>
				{title}
				<Screen
					footer={
						<ActionBar>
							<Button onPress={leave}>
								<Button.Label>Fermer</Button.Label>
							</Button>
						</ActionBar>
					}
				>
					<SessionEnd guided={guided} />
				</Screen>
			</>
		);
	}

	// A routine of one exercise is its own preview: its only button does it
	const isSingle = guided.isQuick && guided.queue.length === 1;
	if (!draft.begun && !hasWork(draft) && !isSingle) {
		return (
			<>
				{title}
				<Screen
					footer={
						<ActionBar>
							<BeginButton guided={guided} />
						</ActionBar>
					}
				>
					<SessionPreview guided={guided} />
				</Screen>
			</>
		);
	}

	const index = currentIndex(draft, guided.queue);
	const step = guided.queue[index] ?? null;
	const movement = step ? guided.movementOf(step) : null;
	const isCorrecting = Boolean(draft.finishedAt);
	const showRest = draft.rest && restPhase(draft.rest, guided.now) !== "done";
	const feelSlot = guided.slots.find((slot) => slot.id === feelSlotId) ?? null;
	const feelExercise = feelSlot ? draft.exercises[feelSlot.id] : undefined;
	const feelStep = guided.queue.find((item) => item.slotId === feelSlotId);
	const feelName =
		(feelStep && guided.movementOf(feelStep)?.name) ?? feelSlot?.movement.name;

	const actions = (
		<>
			{showRest && draft.rest && (
				<RestPanel
					timer={draft.rest}
					now={guided.now}
					onAdjust={guided.changeRest}
					onSkip={guided.stopRest}
				/>
			)}
			{!step ? (
				<Button onPress={guided.finish}>
					<Button.Label>Terminer la séance</Button.Label>
				</Button>
			) : guided.isQuick ? (
				<QuickActions
					key={step.key}
					guided={guided}
					step={step}
					index={index}
					onCancel={isCorrecting ? guided.finish : null}
				/>
			) : (
				<SetActions
					// An alternative picked before the first set changes what is proposed
					key={`${step.key}:${movement?.id ?? ""}`}
					guided={guided}
					step={step}
					index={index}
					onCancel={isCorrecting ? guided.finish : null}
					onDone={() => setFeelSlotId(step.isLastOfSlot ? step.slotId : null)}
				/>
			)}
		</>
	);

	return (
		<>
			{title}
			<KeepAwake />
			<Screen
				keyboard
				footer={isInline ? undefined : <ActionBar>{actions}</ActionBar>}
			>
				<View className="gap-6">
					{step ? (
						<SessionStep key={step.slotId} guided={guided} step={step} />
					) : (
						<Text className="text-xl font-semibold">
							Tous les exercices sont faits
						</Text>
					)}

					{isInline && <View className="gap-3">{actions}</View>}

					{isSingle && <SessionPlace guided={guided} />}

					{feelSlot && !isCorrecting && (
						<Pressable
							onPress={() => setIsFeelOpen(true)}
							accessibilityRole="button"
							className="min-h-12 justify-center rounded-2xl bg-surface px-4 py-3 active:opacity-60"
						>
							<Text>{feelName} : c’est fait</Text>
							<Text className="text-sm text-muted">
								{feelText(feelExercise?.feel) ?? "Noter mon ressenti"}
							</Text>
						</Pressable>
					)}

					{guided.sync.error && hasWork(draft) && (
						<Text className="text-sm text-muted" accessibilityRole="alert">
							Pas de réseau : ce que tu fais est gardé sur le téléphone et
							s’enverra tout seul.
						</Text>
					)}

					{!isCorrecting && !isSingle && (
						<SessionOutline
							guided={guided}
							currentKey={step?.key ?? null}
							onPick={guided.goTo}
							onAbandoned={leave}
						/>
					)}
				</View>

				<FeelSheet
					isOpen={isFeelOpen && feelSlot !== null}
					title={feelName ?? ""}
					initial={{
						effort: feelExercise?.effort ?? null,
						feel: feelExercise?.feel ?? null,
					}}
					showEffort
					tolerance={readTolerance(feelSlot?.tolerance)}
					onSave={(value) => guided.noteFeel(feelSlotId, value)}
					onClose={() => setIsFeelOpen(false)}
				/>
			</Screen>
		</>
	);
}
