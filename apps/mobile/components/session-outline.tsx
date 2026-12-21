import {
	CheckCircleIcon,
	ChevronDown,
	ChevronUp,
	CircleIcon,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { setLabel } from "@/lib/load-format";
import { entryText } from "@/lib/session/quick-routine";
import { partLabel, type QueueStep } from "@/lib/session/set-queue";
import { slotOrder } from "@/lib/session/session-text";
import type { GuidedSession } from "@/lib/session/use-guided-session";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

const SIDES = { left: "G", right: "D" } as const;

/** Every exercise of the session with its sets: a tap on one goes to it, to do it now or correct it */
export function SessionSteps(props: {
	guided: GuidedSession;
	currentKey: string | null;
	onPick: (index: number) => void;
}) {
	const colors = useThemeColors();
	const { guided } = props;
	const draft = guided.draft;

	const result = (step: QueueStep) => {
		const set = draft?.sets[step.key];
		if (set)
			return setLabel(
				{ weight: set.weight, count: set.reps },
				{
					load_type: guided.movementOf(step)?.load_type ?? "external",
					measure: step.measure,
				},
			);
		return draft?.skipped.includes(step.key) ? "passée" : null;
	};

	return (
		<View className="gap-4">
			{slotOrder(guided.queue).map((slotId) => {
				const steps = guided.queue.filter((step) => step.slotId === slotId);
				const isDone = steps.every(
					(step) => draft?.sets[step.key] || draft?.skipped.includes(step.key),
				);
				const isSkipped = steps.every((step) =>
					draft?.skipped.includes(step.key),
				);
				const first = steps.find((step) => !result(step)) ?? steps[0];
				const entry = guided.isQuick ? guided.entryOf(slotId) : null;
				const Icon = isDone && !isSkipped ? CheckCircleIcon : CircleIcon;
				const name = guided.movementOf(steps[0])?.name ?? "";
				return (
					<View key={slotId} className="gap-2">
						<Pressable
							onPress={() => props.onPick(guided.queue.indexOf(first))}
							accessibilityRole="button"
							accessibilityLabel={`${name}, ${isSkipped ? "passé" : isDone ? "fait" : "à faire"}`}
							className="min-h-11 flex-row items-center gap-3 active:opacity-60"
						>
							<Icon
								size={22}
								color={
									isDone && !isSkipped ? colors.brand : colors.mutedForeground
								}
							/>
							<View className="flex-1">
								<Text
									className={cn(
										steps.some((step) => step.key === props.currentKey) &&
											"font-semibold",
									)}
								>
									{name}
								</Text>
								{(entry || isSkipped) && (
									<Text className="text-sm text-muted">
										{isSkipped
											? "Passé"
											: entry && entryText(entry, steps[0].measure)}
									</Text>
								)}
							</View>
						</Pressable>
						{!guided.isQuick && (
							<View className="flex-row flex-wrap gap-2 pl-9">
								{steps.map((step) => {
									const done = result(step);
									const part = `${step.kind === "working" ? step.setIndex + 1 : partLabel(step)}${step.side ? ` ${SIDES[step.side]}` : ""}`;
									return (
										<Pressable
											key={step.key}
											onPress={() => props.onPick(guided.queue.indexOf(step))}
											accessibilityRole="button"
											accessibilityLabel={`${name}, ${partLabel(step)}, ${done ?? "à faire"}`}
											className={cn(
												"min-h-11 min-w-11 items-center justify-center rounded-xl bg-default px-3 active:opacity-60",
												step.key === props.currentKey && "border border-accent",
											)}
										>
											<Text className={cn("text-sm", !done && "text-muted")}>
												{done ?? part}
											</Text>
										</Pressable>
									);
								})}
							</View>
						)}
					</View>
				);
			})}
		</View>
	);
}

// The whole session, folded under the exercise in progress: its exercises, then the two ways to stop
export function SessionOutline(props: {
	guided: GuidedSession;
	currentKey: string | null;
	onPick: (index: number) => void;
	onAbandoned: () => void;
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const { guided } = props;
	const Chevron = isOpen ? ChevronUp : ChevronDown;
	const setCount = Object.keys(guided.draft?.exercises ?? {}).length;

	const abandon = () => {
		// Opened by the app, the session goes with what it holds; one that was there before stays
		const isOwn = Boolean(guided.draft?.session);
		Alert.alert(
			"Abandonner la séance ?",
			setCount === 0
				? "Rien n’a été noté : elle ne laissera aucune trace."
				: isOwn
					? "Ce que tu as noté pendant cette séance sera supprimé."
					: "Ce qui n’est pas encore envoyé sera supprimé.",
			[
				{ text: "Continuer la séance", style: "cancel" },
				{
					text: "Abandonner",
					style: "destructive",
					onPress: () => {
						guided.abandon();
						props.onAbandoned();
					},
				},
			],
		);
	};

	return (
		<View className="gap-4">
			<Pressable
				onPress={() => setIsOpen((open) => !open)}
				accessibilityRole="button"
				accessibilityState={{ expanded: isOpen }}
				className="min-h-11 flex-row items-center justify-between active:opacity-60"
			>
				<Text className="text-muted">Toute la séance</Text>
				<Chevron size={18} color={colors.mutedForeground} />
			</Pressable>
			{isOpen && (
				<>
					<SessionSteps
						guided={guided}
						currentKey={props.currentKey}
						onPick={(index) => {
							setIsOpen(false);
							props.onPick(index);
						}}
					/>
					<View className="flex-row flex-wrap gap-2">
						{setCount > 0 && (
							<Button variant="secondary" size="sm" onPress={guided.finish}>
								<Button.Label>Terminer maintenant</Button.Label>
							</Button>
						)}
						<Button variant="ghost" size="sm" onPress={abandon}>
							<Button.Label className="text-danger">
								Abandonner la séance
							</Button.Label>
						</Button>
					</View>
				</>
			)}
		</View>
	);
}
