import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { ArrowDownIcon, ArrowUpIcon, InfoIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { Chip } from "@/components/chip";
import { CuesSheet } from "@/components/cues-sheet";
import { MovementFrames } from "@/components/movement-frames";
import { TimerCompact } from "@/components/timer-compact";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { setLabel, targetLabel } from "@/lib/load-format";
import type { SetTarget } from "@/lib/progression/engine";
import {
	increaseSentence,
	stagnationSentence,
} from "@/lib/progression/reason-text";
import { hasCues } from "@/lib/program/cues";
import { setDoseText, slotDoseLine } from "@/lib/program/dose-text";
import { hasNoLoad, type ProgressionRule } from "@/lib/queries/types";
import { chronoSeconds, entryText } from "@/lib/session/quick-routine";
import { positionText } from "@/lib/session/session-text";
import type { QueueStep } from "@/lib/session/set-queue";
import type { GuidedSession } from "@/lib/session/use-guided-session";
import { useThemeColors } from "@/lib/theme";

// Why this target: the rule behind it, in a sentence. `alternative`: the slot's alternative for a
// stagnation, offered on a key lift that stagnates while it can still be swapped
function reasonLabel(
	step: QueueStep,
	target: SetTarget | null,
	noLoad: boolean,
	rule: ProgressionRule | null,
	alternative: string | null,
) {
	if (!target) return null;
	const more =
		step.measure === "duration" ? "tiens plus longtemps" : "vise plus de reps";
	const swap = alternative ? ` Tu peux aussi passer à « ${alternative} ».` : "";
	const stagnation =
		step.kind === "working"
			? stagnationSentence(target.reason, step.measure)
			: null;
	if (stagnation) return `${stagnation}${swap}`;
	// The duration rule raises the seconds, with or without a load
	if (
		step.kind === "working" &&
		target.reason === "increase" &&
		rule === "duration"
	)
		return increaseSentence(rule);
	if (step.kind === "working" && target.reason === "calibration" && !noLoad)
		return step.measure === "duration"
			? "Première fois : tiens le temps qui te va, l’app partira de là."
			: "Première fois : commence léger et trouve ta charge.";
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
			return increaseSentence(rule);
		case "repeat":
			return `Même charge que la dernière fois : ${more}.`;
		case "derived":
			return "Calculée à partir de la série précédente.";
		default:
			return null;
	}
}

/** How much of the session is behind: the steps done or skipped */
function Progress(props: { guided: GuidedSession }) {
	const { queue, draft } = props.guided;
	const done = queue.filter(
		(step) => draft?.sets[step.key] || draft?.skipped.includes(step.key),
	).length;
	return (
		<View className="h-1.5 overflow-hidden rounded-full bg-default">
			<View
				className="h-full rounded-full bg-accent"
				style={{ width: `${(done / Math.max(1, queue.length)) * 100}%` }}
			/>
		</View>
	);
}

// The one thing to do now: the movement, its dose, its image, what helps to do it right. The rest of what
// the app knows of it is behind « Détails ».
export function SessionStep(props: { guided: GuidedSession; step: QueueStep }) {
	const colors = useThemeColors();
	const { guided, step } = props;
	const [showCues, setShowCues] = useState(false);
	const [showDetails, setShowDetails] = useState(false);

	const slot = guided.slotOf(step);
	const movement = guided.movementOf(step);
	if (!slot || !movement) return null;

	const noLoad = hasNoLoad(movement);
	const loadFormat = { load_type: movement.load_type, measure: step.measure };
	const target = guided.targetOf(step);
	const last = guided.isQuick ? null : guided.lastOf(step);
	const prescription =
		step.kind === "working" && !guided.isQuick
			? (slot.set_prescriptions[step.setIndex] ?? null)
			: null;
	const entry = guided.isQuick ? guided.entryOf(slot.id) : null;
	const isChanged = guided.draft?.entries?.[slot.id] !== undefined;

	// The dose, as big as the name: what to do in this set, or in the whole exercise of a routine
	const targetText = target ? targetLabel(target, loadFormat) : null;
	const holdSeconds = prescription?.hold_seconds ?? null;
	const dose = guided.isQuick
		? entry && isChanged
			? entryText(entry, step.measure)
			: slotDoseLine(
					{ set_prescriptions: slot.set_prescriptions },
					step.measure,
					{ unilateral: movement.unilateral },
				)
		: holdSeconds && prescription
			? [
					setDoseText(prescription, step.measure),
					target?.weight
						? targetLabel({ ...target, repMin: null, repMax: null }, loadFormat)
						: null,
				]
					.filter(Boolean)
					.join(" · ")
			: (targetText ??
				(prescription ? setDoseText(prescription, step.measure) : null));
	const chrono =
		entry !== null
			? chronoSeconds(entry, step.measure)
			: (holdSeconds ??
				(step.measure === "duration"
					? (target?.repMin ?? prescription?.rep_min ?? null)
					: null));

	const supersetMembers =
		!guided.isQuick && slot.superset_group
			? guided.slots.filter(
					(other) =>
						other.superset_group === slot.superset_group &&
						other.id !== slot.id,
				)
			: [];
	const variant = guided.variantOf(step);
	// An alternative can replace the slot's movement until its first set is done
	const alternatives = guided.alternativesOf(step);
	const canSwap =
		step.kind !== "switch" &&
		alternatives.length > 1 &&
		!guided.queue.some(
			(other) => other.slotId === step.slotId && guided.draft?.sets[other.key],
		);
	const stagnationAlternative =
		canSwap &&
		slot.is_key_lift &&
		movement.id === slot.movement_id &&
		(target?.reason === "deload" || target?.reason === "stalled")
			? (slot.alternatives.find((a) => a.reason === "stagnation")?.movement
					.name ?? null)
			: null;
	const reason = reasonLabel(
		step,
		target,
		noLoad,
		slot.progression_rule,
		stagnationAlternative,
	);
	// A short note alone reads on the screen; anything longer is one tap away
	const shortNote =
		!hasCues(slot.cues, null) && slot.note && slot.note.length <= 160
			? slot.note
			: null;
	const hasSheet = !shortNote && hasCues(slot.cues, slot.note);
	const hasDetails =
		canSwap || Boolean(reason) || last !== null || Boolean(slot.tempo);

	return (
		<View className="gap-5">
			<View className="gap-2">
				<Text className="text-sm font-medium text-muted">
					{positionText(guided.queue, step, guided.isQuick) || guided.name}
				</Text>
				{guided.queue.length > 1 && <Progress guided={guided} />}
			</View>

			<View className="gap-1">
				<Text className="text-3xl font-semibold" accessibilityRole="header">
					{movement.name}
				</Text>
				{dose ? (
					<View className="flex-row items-center gap-1">
						<Text className="shrink text-xl">{dose}</Text>
						{target?.reason === "increase" && (
							<ArrowUpIcon size={18} color={colors.brand} />
						)}
						{target?.reason === "deload" && (
							<ArrowDownIcon size={18} color={colors.brand} />
						)}
					</View>
				) : null}
				{slot.effort_cap !== null && (
					<Text className="text-muted">
						Effort : {String(slot.effort_cap).replace(".", ",")} sur 10 au plus
					</Text>
				)}
				{supersetMembers.length > 0 && (
					<Text className="text-muted">
						En alternance avec{" "}
						{supersetMembers.map((other) => other.movement.name).join(", ")}
					</Text>
				)}
				{variant && (variant.badge || variant.label) && (
					<Text className="text-muted">
						{[variant.badge, variant.label]
							.filter(Boolean)
							.join(" · ")
							.replace(/^./, (c) => c.toUpperCase())}
					</Text>
				)}
			</View>

			{shortNote && <Text className="text-muted">{shortNote}</Text>}

			{movement.image_paths.length > 0 && (
				<MovementFrames key={movement.id} movement={movement} />
			)}

			{chrono ? (
				<TimerCompact
					key={step.key}
					durationSeconds={chrono}
					label={step.measure === "duration" ? "Chrono" : "Tenue"}
				/>
			) : null}

			<View className="flex-row flex-wrap items-center gap-2">
				{hasSheet && (
					<Button
						size="sm"
						variant="secondary"
						onPress={() => setShowCues(true)}
					>
						<InfoIcon size={16} color={colors.foreground} />
						<Button.Label>Consignes</Button.Label>
					</Button>
				)}
				{hasDetails && (
					<Button
						size="sm"
						variant="ghost"
						onPress={() => setShowDetails((open) => !open)}
						accessibilityState={{ expanded: showDetails }}
					>
						<Button.Label>
							{showDetails ? "Masquer les détails" : "Détails"}
						</Button.Label>
					</Button>
				)}
			</View>

			{showDetails && (
				<View className="gap-3 rounded-card bg-surface p-4">
					{reason && <Text className="text-muted">{reason}</Text>}
					{last && (
						<Text className="text-muted">
							{`Dernière fois, ${format(new Date(last.date), "EEEE d MMMM", { locale: fr })} : ${last.sets.map((set) => setLabel(set, loadFormat)).join(" · ")}`}
						</Text>
					)}
					{slot.tempo && (
						<Text className="text-muted">Tempo : {slot.tempo}</Text>
					)}
					{canSwap && (
						<View className="gap-2">
							<Text className="font-medium">Faire un autre exercice</Text>
							<View className="flex-row flex-wrap gap-2">
								{alternatives.map((option) => (
									<Chip
										key={option.id}
										label={option.name}
										isSelected={option.id === movement.id}
										onPress={() => guided.swap(step.slotId, option.id)}
									/>
								))}
							</View>
						</View>
					)}
				</View>
			)}

			<CuesSheet
				title={movement.name}
				slot={
					showCues
						? {
								cues: slot.cues,
								note: slot.note,
								dose: slotDoseLine(slot, movement.measure, {
									unilateral: movement.unilateral,
									rest: !guided.isQuick,
								}),
							}
						: null
				}
				onClose={() => setShowCues(false)}
			/>
		</View>
	);
}
