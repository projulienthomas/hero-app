import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { useKeepAwake } from "expo-keep-awake";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input } from "heroui-native";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	CheckIcon,
	CloudOffIcon,
	SkipForwardIcon,
} from "lucide-react-native";
import { useRef, useState } from "react";
import {
	ActivityIndicator,
	Alert,
	Keyboard,
	Pressable,
	View,
} from "react-native";

import { MovementFrames } from "@/components/movement-frames";
import { MovementThumbnail } from "@/components/movement-thumbnail";
import { RestPanel } from "@/components/rest-panel";
import {
	Screen,
	SCREEN_CONTENT,
	ScreenLoading,
	ScreenMessage,
} from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { formatNumber } from "@/lib/journal/values";
import { setLabel, targetLabel } from "@/lib/load-format";
import {
	COUNT_MAX_LENGTH,
	countProblem,
	LOAD_MAX_LENGTH,
	loadProblem,
	parseSetNumber,
} from "@/lib/logged-sets";
import { FormError } from "@/components/form-error";
import { hasNoLoad } from "@/lib/queries/types";
import type { SetTarget } from "@/lib/progression/engine";
import { currentIndex } from "@/lib/session/draft";
import { restPhase } from "@/lib/session/rest";
import { partLabel, type QueueStep } from "@/lib/session/set-queue";
import { useGuidedSession } from "@/lib/session/use-guided-session";
import { createTapGuard } from "@/lib/tap-guard";
import { useThemeColors } from "@/lib/theme";
import { trophyTitle } from "@/lib/trophies";
import { cn } from "@/lib/utils";

// "12,5" and "12.5" are both accepted, like every set form; empty or unreadable input is null
function parseNumber(value: string): number | null {
	if (value.trim() === "") return null;
	const parsed = parseSetNumber(value);
	return Number.isNaN(parsed) ? null : parsed;
}

// Why this target: the rule behind it, in a sentence. `alternative`: the slot's alternative for a
// stagnation, offered on a key lift that stagnates while it can still be swapped
function reasonLabel(
	step: QueueStep,
	target: SetTarget | null,
	noLoad: boolean,
	allSets: boolean,
	alternative: string | null,
) {
	if (!target) return null;
	const more =
		step.measure === "duration" ? "tiens plus longtemps" : "vise plus de reps";
	const swap = alternative ? ` Tu peux aussi passer à « ${alternative} ».` : "";
	if (step.kind === "working" && target.reason === "deload")
		return `Trois séances sans progresser : on allège pour repartir.${swap}`;
	if (step.kind === "working" && target.reason === "stalled")
		return `Trois séances sans progresser : même objectif, ${step.measure === "duration" ? "tiens au moins le bas de la fourchette" : "vise au moins le bas de la fourchette"}.${swap}`;
	// Without a load, the progression is on the reps or the seconds only
	if (noLoad)
		return step.kind === "working"
			? "Sans charge : vise le haut de la fourchette."
			: null;
	if (step.kind === "warmup")
		return "Échauffement : monte progressivement vers ta première série.";
	if (step.kind === "drop") return "Charge réduite, enchaîne sans repos.";
	switch (target.reason) {
		case "increase":
			// all_sets: every set reached the upper half of its range, not necessarily the top
			return allSets
				? "Toutes tes séries étaient dans le haut de la fourchette la dernière fois : la charge monte."
				: "Tu as atteint le haut de la fourchette la dernière fois : la charge monte.";
		case "repeat":
			return `Même charge que la dernière fois : ${more}.`;
		case "derived":
			return "Calculée à partir de la série précédente.";
		default:
			return null;
	}
}

function sideLabel(side: QueueStep["side"]) {
	if (side === "left") return "côté gauche";
	if (side === "right") return "côté droit";
	return null;
}

// Guided session: the day's sets one after the other (supersets alternate), the rest after each set,
// and a draft on the device so a killed app picks up where it was (ADR-0002)
export default function GuidedSession() {
	useKeepAwake();
	const params = useLocalSearchParams<{ sessionId: string }>();
	const router = useRouter();
	const themeColors = useThemeColors();
	const guided = useGuidedSession(params.sessionId);

	const [weight, setWeight] = useState("");
	const [reps, setReps] = useState("");
	const [filledFor, setFilledFor] = useState<string | null>(null);
	const [isFinishing, setIsFinishing] = useState(false);
	const [showFrames, setShowFrames] = useState(false);
	// The value refused by « Série faite », shown under the fields until it is edited
	const [entryProblem, setEntryProblem] = useState<{
		field: "weight" | "reps";
		message: string;
	} | null>(null);

	// Held from the tap on « Terminer la séance » until it is cancelled or done (tap-guard.ts)
	const finishGuard = useRef(createTapGuard()).current;

	const draft = guided.draft;
	const index = draft ? currentIndex(draft, guided.queue) : 0;
	const step = guided.queue[index] ?? null;
	const target = step ? guided.targetOf(step) : null;
	const last = step ? guided.lastOf(step) : null;
	const movement = step ? guided.movementOf(step) : null;
	// Done without a load: nothing to enter, the set is logged at 0 kg
	const noLoad = movement ? hasNoLoad(movement) : false;
	// How its loads read (PDC, no load): the step's movement, else an external load
	const loadFormat = {
		load_type: movement?.load_type ?? "external",
		measure: step?.measure ?? "reps",
	};

	// Fill the inputs once per step and movement (an alternative picked before the slot's first set
	// changes the target): what was logged, else the target load, else (calibration) the load of the
	// slot's previous set in this session. Not before the target is known.
	const fillKey = step ? `${step.key}:${movement?.id ?? ""}` : null;
	if (
		!guided.isLoading &&
		step &&
		draft &&
		filledFor !== fillKey &&
		(target || !guided.targetsPending || draft.sets[step.key])
	) {
		const logged = draft.sets[step.key];
		const previous = guided.queue
			.slice(0, index)
			.reverse()
			.find((s) => s.slotId === step.slotId && draft.sets[s.key]);
		const fallback = previous ? draft.sets[previous.key].weight : null;
		const load = logged ? logged.weight : (target?.weight ?? fallback);
		setFilledFor(fillKey);
		setEntryProblem(null);
		setWeight(load === null ? "" : formatNumber(load));
		// Warm-up reps are fixed: prefilled so the set is one tap
		setReps(
			logged
				? String(logged.reps)
				: step.kind === "warmup" && target?.repMax
					? String(target.repMax)
					: "",
		);
	}

	const stepLabel = (s: QueueStep) => {
		const movement = guided.movementOf(s);
		const side = sideLabel(s.side);
		return `${movement?.name ?? "?"}, ${partLabel(s)}${side ? ` (${side})` : ""}`;
	};

	const handleDone = () => {
		if (!step) return;
		const w = noLoad ? 0 : parseNumber(weight);
		// A warm-up left empty counts its planned reps
		const r =
			parseNumber(reps) ??
			(step.kind === "warmup" ? (target?.repMax ?? null) : null);
		const sentence = (text: string) =>
			text.replace(/^./, (c) => c.toUpperCase());
		const countIssue =
			r === null
				? step.measure === "duration"
					? "Indique la durée en secondes."
					: "Indique le nombre de reps."
				: countProblem(r, step.measure, true);
		const loadIssue = w === null ? "Indique la charge." : loadProblem(w);
		if (loadIssue || countIssue) {
			setEntryProblem(
				loadIssue
					? { field: "weight", message: sentence(loadIssue) }
					: { field: "reps", message: sentence(countIssue ?? "") },
			);
			return;
		}
		Keyboard.dismiss();
		guided.complete(index, { weight: w ?? 0, reps: r ?? 0 });
	};

	const handleFinish = () => {
		// A second tap stacks no alert and finishes nothing twice
		if (!finishGuard.take()) return;
		const run = async () => {
			setIsFinishing(true);
			try {
				const result = await guided.finish();
				if (!result.closed) {
					Alert.alert(
						"Pas encore envoyé",
						"Des séries n'ont pas pu être envoyées. Elles restent sur le téléphone : réessaie quand tu as du réseau.",
					);
					return;
				}
				// Back to the session screen below. Resumed at launch, there is none: dismissTo then
				// replaces this screen with the session, above the tabs.
				const goToSession = () =>
					router.dismissTo({
						pathname: "/(protected)/session/[id]",
						params: { id: params.sessionId },
					});
				if (result.trophies.length > 0) {
					Alert.alert(
						"Nouveaux trophées 🏆",
						result.trophies
							.map(
								(t) =>
									`${t.name} : ${trophyTitle(t.trophy_type)} (${t.description})`,
							)
							.join("\n"),
						[{ text: "OK", onPress: goToSession }],
					);
				} else {
					goToSession();
				}
			} catch (error) {
				Alert.alert(
					"Erreur",
					errorMessage(error, "Impossible de terminer la séance."),
				);
			} finally {
				setIsFinishing(false);
				finishGuard.release();
			}
		};
		if (guided.isFinished) {
			run();
			return;
		}
		Alert.alert(
			"Terminer la séance ?",
			"Les séries restantes ne seront pas enregistrées.",
			[
				{
					text: "Continuer",
					style: "cancel",
					onPress: () => finishGuard.release(),
				},
				{ text: "Terminer", style: "destructive", onPress: run },
			],
			{ onDismiss: () => finishGuard.release() },
		);
	};

	if (guided.isGone) {
		return (
			<View className="flex-1 items-center justify-center gap-4 bg-background p-6">
				<Text className="text-center text-lg font-semibold">
					Cette séance n’existe plus
				</Text>
				<Text className="text-center text-muted">
					Elle a été supprimée. Les séries notées ici pendant la séance guidée
					ne peuvent plus y être enregistrées.
				</Text>
				<Button
					variant="secondary"
					onPress={async () => {
						await guided.discard();
						router.back();
					}}
				>
					<Button.Label>Fermer la séance guidée</Button.Label>
				</Button>
			</View>
		);
	}

	if (guided.isUnavailable) {
		return (
			<View className="flex-1 items-center justify-center gap-4 bg-background p-6">
				<CloudOffIcon size={32} color={themeColors.mutedForeground} />
				<Text className="text-center text-lg font-semibold">
					Séance indisponible hors connexion
				</Text>
				<Text className="text-center text-muted">
					Cette séance n’a pas encore été chargée sur le téléphone. Retrouve du
					réseau pour l’ouvrir : les séries déjà faites restent enregistrées
					ici.
				</Text>
				<Button variant="secondary" onPress={guided.reload}>
					<Button.Label>Réessayer</Button.Label>
				</Button>
			</View>
		);
	}

	if (guided.isLoading) {
		return <ScreenLoading />;
	}

	if (!guided.day || guided.queue.length === 0) {
		return (
			<ScreenMessage message="Cette séance n’est liée à aucun jour du programme, ou ce jour n’a pas d’exercice. La séance guidée suit les exercices d’un jour." />
		);
	}

	const slot = step ? guided.slotOf(step) : null;
	const allSets = slot?.progression_rule === "all_sets";
	const unit = step?.measure === "duration" ? "s" : "reps";
	const setCount = step
		? guided.queue.filter(
				(s) =>
					s.slotId === step.slotId &&
					s.kind === "working" &&
					s.side !== "right",
			).length
		: 0;
	// An alternative can replace the slot's movement until its first set is logged
	const alternatives = step ? guided.alternativesOf(step) : [];
	const canSwap =
		!!step &&
		step.kind !== "switch" &&
		alternatives.length > 1 &&
		!guided.queue.some((s) => s.slotId === step.slotId && draft?.sets[s.key]);
	// A key lift that stagnates suggests its alternative for a stagnation (docs/FLOWS.md, "Swap a
	// movement"), while the slot can still be swapped and the original movement is the one done
	const stagnationAlternative =
		canSwap &&
		slot?.is_key_lift &&
		movement?.id === slot.movement_id &&
		(target?.reason === "deload" || target?.reason === "stalled")
			? (slot.alternatives.find((a) => a.reason === "stagnation")?.movement
					.name ?? null)
			: null;
	const supersetMembers = slot?.superset_group
		? guided.day.slots.filter((s) => s.superset_group === slot.superset_group)
		: [];
	const rest = draft?.rest ?? null;
	const showRest = rest && restPhase(rest, guided.now) !== "done";
	const doneCount = guided.queue.filter(
		(s) => draft?.sets[s.key] || draft?.skipped.includes(s.key),
	).length;

	return (
		<Screen
			keyboard
			// Room for the finish button laid over the end of the list
			contentContainerClassName="gap-4 pb-16"
			footer={
				<View className="absolute bottom-8 left-4 right-4">
					<View className={SCREEN_CONTENT}>
						<Button
							variant={guided.isFinished ? "primary" : "secondary"}
							onPress={handleFinish}
							isDisabled={isFinishing}
						>
							{isFinishing ? (
								<ActivityIndicator size="small" />
							) : (
								<Button.Label>Terminer la séance</Button.Label>
							)}
						</Button>
					</View>
				</View>
			}
		>
			<View className="flex-row items-center justify-between">
				<Text className="text-lg font-semibold">{guided.day.name}</Text>
				<Text className="text-sm text-muted">
					{doneCount}/{guided.queue.length} séries
				</Text>
			</View>

			{step && movement ? (
				<View className="rounded-2xl border border-border bg-surface p-4 gap-3">
					<View className="flex-row items-center gap-3">
						<Pressable
							onPress={() => setShowFrames((v) => !v)}
							disabled={movement.image_paths.length === 0}
							accessibilityRole="button"
							accessibilityLabel={
								showFrames ? "Masquer le mouvement" : "Voir le mouvement"
							}
						>
							<MovementThumbnail movement={movement} />
						</Pressable>
						<View className="flex-1">
							<Text className="text-xl font-bold">{movement.name}</Text>
							<Text className="text-sm text-muted">
								{step.kind === "working"
									? `Série ${step.setIndex + 1}/${setCount}`
									: partLabel(step).replace(/^./, (c) => c.toUpperCase())}
								{sideLabel(step.side) ? ` · ${sideLabel(step.side)}` : ""}
								{supersetMembers.length > 1
									? ` · superset avec ${supersetMembers
											.filter((s) => s.id !== step.slotId)
											.map((s) => s.movement.name)
											.join(", ")}`
									: ""}
							</Text>
						</View>
					</View>

					{showFrames && (
						<MovementFrames key={movement.id} movement={movement} />
					)}

					{canSwap && (
						<View className="gap-2">
							<Text className="text-sm text-muted">
								Exercice fait aujourd’hui
							</Text>
							<View className="flex-row flex-wrap gap-2">
								{alternatives.map((option) => (
									<Pressable
										key={option.id}
										onPress={() => guided.swap(step.slotId, option.id)}
										accessibilityRole="button"
										accessibilityState={{
											selected: option.id === movement.id,
										}}
										className={cn(
											"px-3 py-1.5 rounded-lg border",
											option.id === movement.id
												? "bg-foreground border-foreground"
												: "border-border bg-default/30",
										)}
									>
										<Text
											className={cn(
												"text-sm",
												option.id === movement.id
													? "text-background font-medium"
													: "text-foreground",
											)}
										>
											{option.name}
										</Text>
									</Pressable>
								))}
							</View>
						</View>
					)}

					{target?.reason === "calibration" && !noLoad ? (
						<Text className="text-sm text-muted">
							{unit === "s"
								? "Pas d’historique : tiens le temps qui te va, la prochaine fois l’app partira de là."
								: "Pas d’historique : commence léger et trouve ta charge."}
						</Text>
					) : (
						target &&
						targetLabel(target, loadFormat) && (
							<View className="gap-0.5">
								<View className="flex-row items-center gap-1">
									<Text className="text-base">
										Objectif : {targetLabel(target, loadFormat)}
									</Text>
									{target?.reason === "increase" && (
										<ArrowUpIcon size={16} color={themeColors.brand} />
									)}
									{target?.reason === "deload" && (
										<ArrowDownIcon size={16} color={themeColors.brand} />
									)}
								</View>
								{reasonLabel(
									step,
									target,
									noLoad,
									allSets,
									stagnationAlternative,
								) && (
									<Text className="text-sm text-muted">
										{reasonLabel(
											step,
											target,
											noLoad,
											allSets,
											stagnationAlternative,
										)}
									</Text>
								)}
							</View>
						)
					)}
					{last && (
						<Text
							className="text-sm text-muted"
							accessibilityLabel={`La dernière fois, ${format(new Date(last.date), "EEEE d MMMM", { locale: fr })} : ${last.sets.map((set) => setLabel(set, loadFormat)).join(", ")}`}
						>
							{`Dernière fois (${format(new Date(last.date), "EEE d MMM", { locale: fr })}) : `}
							{last.sets.map((set, i) => (
								<Text
									key={i}
									className={cn(
										"text-sm",
										i === last.setIndex
											? "font-semibold text-foreground"
											: "text-muted",
									)}
								>
									{i > 0 ? " · " : ""}
									{setLabel(set, loadFormat)}
								</Text>
							))}
						</Text>
					)}
					{slot?.tempo && (
						<Text className="text-sm text-muted">Tempo : {slot.tempo}</Text>
					)}
					{slot?.note && (
						<Text className="text-sm text-muted">{slot.note}</Text>
					)}

					<View className="flex-row gap-3">
						{!noLoad && (
							<View className="flex-1">
								<Text className="text-sm text-muted mb-1">Charge (kg)</Text>
								<Input
									variant="secondary"
									value={weight}
									onChangeText={(value) => {
										setWeight(value);
										setEntryProblem(null);
									}}
									isInvalid={entryProblem?.field === "weight"}
									maxLength={LOAD_MAX_LENGTH}
									keyboardType="decimal-pad"
									placeholder="0"
									accessibilityLabel="Charge en kilos"
								/>
							</View>
						)}
						<View className="flex-1">
							<Text className="text-sm text-muted mb-1">
								{unit === "s" ? "Durée (s)" : "Reps"}
							</Text>
							<Input
								variant="secondary"
								value={reps}
								onChangeText={(value) => {
									setReps(value);
									setEntryProblem(null);
								}}
								isInvalid={entryProblem?.field === "reps"}
								maxLength={COUNT_MAX_LENGTH}
								keyboardType="number-pad"
								placeholder={target?.repMax?.toString() ?? "0"}
								accessibilityLabel={
									unit === "s" ? "Durée en secondes" : "Répétitions"
								}
							/>
						</View>
					</View>

					<FormError message={entryProblem?.message} />

					<Button onPress={handleDone}>
						<CheckIcon
							size={18}
							color={themeColors.accentForeground}
							strokeWidth={2}
						/>
						<Button.Label>Série faite</Button.Label>
					</Button>
					<Button
						variant="ghost"
						size="sm"
						onPress={() => {
							Keyboard.dismiss();
							guided.skip(index);
						}}
					>
						<SkipForwardIcon size={16} color={themeColors.foreground} />
						<Button.Label>Passer cette série</Button.Label>
					</Button>
				</View>
			) : (
				<View className="rounded-2xl bg-default p-4">
					<Text className="text-lg font-semibold">
						Toutes les séries sont faites
					</Text>
					<Text className="text-sm text-muted">
						Termine la séance pour l’enregistrer.
					</Text>
				</View>
			)}

			{(guided.sendError || guided.isSending) && (
				<Pressable
					onPress={guided.retry}
					disabled={guided.isSending}
					className="flex-row items-center gap-2 rounded-xl bg-default px-3 py-2"
				>
					{guided.isSending ? (
						<ActivityIndicator size="small" />
					) : (
						<CloudOffIcon size={16} color={themeColors.mutedForeground} />
					)}
					<Text className="flex-1 text-sm text-muted">
						{guided.isSending
							? "Envoi…"
							: "Pas envoyé : les séries sont gardées sur le téléphone. Toucher pour réessayer."}
					</Text>
				</Pressable>
			)}

			{showRest && rest && (
				<RestPanel
					timer={rest}
					now={guided.now}
					nextLabel={step ? stepLabel(step) : null}
					onAdjust={guided.changeRest}
					onSkip={guided.stopRest}
				/>
			)}

			<View className="gap-1">
				<Text className="text-sm font-medium text-muted mb-1">
					Programme du jour
				</Text>
				{guided.queue.map((s, i) => {
					const logged = draft?.sets[s.key];
					const skipped = draft?.skipped.includes(s.key);
					const stepMovement = guided.movementOf(s);
					return (
						<Pressable
							key={s.key}
							onPress={() => guided.goTo(i)}
							accessibilityRole="button"
							className={cn(
								"flex-row items-center justify-between rounded-lg px-3 py-2",
								i === index ? "bg-default" : "",
							)}
						>
							<Text
								className={cn(
									"text-sm flex-1",
									(logged || skipped) && "text-muted",
									i === index && "font-semibold",
								)}
							>
								{stepLabel(s)}
							</Text>
							<Text className="text-sm text-muted">
								{logged
									? setLabel(
											{ weight: logged.weight, count: logged.reps },
											{
												load_type: stepMovement?.load_type ?? "external",
												measure: s.measure,
											},
										)
									: skipped
										? "passée"
										: ""}
							</Text>
						</Pressable>
					);
				})}
			</View>
		</Screen>
	);
}
