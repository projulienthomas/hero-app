import * as Haptics from "expo-haptics";
import { CheckIcon, ChevronRightIcon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { FeelSheet } from "@/components/feel-sheet";
import { SessionSteps } from "@/components/session-outline";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { celebration, type NewRecord } from "@/lib/motivation/records";
import { fetchNewRecords } from "@/lib/queries/records";
import { hasWork } from "@/lib/session/draft";
import { AS_PLANNED_NOTE } from "@/lib/session/routine-done";
import { feelText } from "@/lib/session/feel";
import { doneText } from "@/lib/session/session-text";
import { readTolerance, sharedTolerance } from "@/lib/session/tolerance";
import type { GuidedSession } from "@/lib/session/use-guided-session";
import { useThemeColors } from "@/lib/theme";
import { trophyTitle } from "@/lib/trophies";

/** null: closed; a slot; "all": the exercises of a routine together */
type FeelFor = string | null;

// The end of a session: it says it is over and what was done. What the session won arrives when the
// server has it; the feel and a correction are offered, never asked.
export function SessionEnd(props: { guided: GuidedSession }) {
	const colors = useThemeColors();
	const { guided } = props;
	const [records, setRecords] = useState<NewRecord[]>([]);
	const [feelFor, setFeelFor] = useState<FeelFor>(null);
	const [isCorrecting, setIsCorrecting] = useState(false);
	const draft = guided.draft;
	const isClosed = Boolean(draft?.closed);
	const sessionId = draft?.sessionId ?? null;

	useEffect(() => {
		Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
	}, []);
	useEffect(() => {
		if (!isClosed || !sessionId) return;
		let isLeft = false;
		fetchNewRecords(sessionId).then((found) => {
			if (!isLeft) setRecords(found);
		});
		return () => {
			isLeft = true;
		};
	}, [isClosed, sessionId]);

	if (!draft) return null;

	const doneSlots = guided.slots.filter((slot) => draft.exercises[slot.id]);
	const setCount = guided.isQuick
		? doneSlots.reduce(
				(sum, slot) => sum + (guided.entryOf(slot.id)?.sets.length ?? 0),
				0,
			)
		: guided.queue.filter((step) => draft.sets[step.key]).length;
	const won = celebration(
		guided.sync.trophies.map(
			(trophy) =>
				`${trophy.name} : ${trophyTitle(trophy.trophy_type)} (${trophy.description})`,
		),
		records,
	);

	if (!hasWork(draft)) {
		return (
			<View className="gap-2 pt-8">
				<Text className="text-3xl font-semibold" accessibilityRole="header">
					Rien de noté
				</Text>
				<Text className="text-muted">
					Tout a été passé : cette séance n’est pas enregistrée.
				</Text>
			</View>
		);
	}

	const feelSlot = guided.slots.find((slot) => slot.id === feelFor) ?? null;
	const feelExercise = feelSlot
		? draft.exercises[feelSlot.id]
		: draft.exercises[doneSlots[0]?.id];
	// A routine is felt as a whole, a guided session exercise by exercise
	const rows = guided.isQuick
		? doneSlots.length > 0
			? [
					{
						key: "all",
						title: "Noter mon ressenti",
						detail: feelText(draft.exercises[doneSlots[0].id].feel),
					},
				]
			: []
		: doneSlots.map((slot) => {
				const step = guided.queue.find((item) => item.slotId === slot.id);
				return {
					key: slot.id,
					title: (step && guided.movementOf(step)?.name) ?? slot.movement.name,
					detail: feelText(draft.exercises[slot.id].feel) ?? "Ressenti",
				};
			});

	return (
		<View className="gap-6 pt-6">
			<View className="items-center gap-3">
				<View className="size-16 items-center justify-center rounded-full bg-accent-soft">
					<CheckIcon size={32} color={colors.brand} strokeWidth={2.5} />
				</View>
				<Text
					className="text-center text-3xl font-semibold"
					accessibilityRole="header"
				>
					Séance terminée
				</Text>
				<Text className="text-center text-muted">
					{draft.asPlanned && doneSlots.length === 0
						? AS_PLANNED_NOTE
						: doneText({
								exercises: doneSlots.length,
								sets: setCount,
								startedAt: draft.startedAt,
								finishedAt: draft.finishedAt ?? draft.updatedAt,
							})}
				</Text>
				<Text className="text-center text-sm text-muted">
					{isClosed
						? "Enregistrée"
						: guided.sync.error
							? "Gardée sur ton téléphone. Elle s’enverra toute seule dès que le réseau revient."
							: "Gardée sur ton téléphone"}
				</Text>
			</View>

			{won && (
				<View className="gap-1 rounded-card bg-surface p-4">
					<Text className="font-semibold">{won.title}</Text>
					<Text className="text-muted">{won.message}</Text>
				</View>
			)}

			{rows.length > 0 && (
				<View className="rounded-card bg-surface px-4 py-1">
					{rows.map((row) => (
						<Pressable
							key={row.key}
							onPress={() => setFeelFor(row.key)}
							accessibilityRole="button"
							accessibilityHint="Note l’effort et le ressenti, si tu veux"
							className="min-h-12 flex-row items-center gap-3 py-2 active:opacity-60"
						>
							<Text className="flex-1">{row.title}</Text>
							{row.detail && (
								<Text className="shrink text-sm text-muted">{row.detail}</Text>
							)}
							<ChevronRightIcon size={18} color={colors.mutedForeground} />
						</Pressable>
					))}
				</View>
			)}

			<View className="gap-4">
				<Button
					variant="ghost"
					size="sm"
					onPress={() => setIsCorrecting((open) => !open)}
					className="self-center"
				>
					<Button.Label>
						{guided.isQuick ? "Corriger un exercice" : "Corriger une série"}
					</Button.Label>
				</Button>
				{isCorrecting && (
					<SessionSteps
						guided={guided}
						currentKey={null}
						onPick={guided.goTo}
					/>
				)}
			</View>

			<FeelSheet
				isOpen={feelFor !== null}
				title={
					guided.isQuick
						? guided.name
						: (rows.find((row) => row.key === feelFor)?.title ?? "")
				}
				initial={{
					effort: feelExercise?.effort ?? null,
					feel: feelExercise?.feel ?? null,
				}}
				showEffort={!guided.isQuick}
				tolerance={
					guided.isQuick
						? sharedTolerance(doneSlots.map((slot) => slot.tolerance))
						: readTolerance(feelSlot?.tolerance)
				}
				onSave={(value) =>
					guided.noteFeel(guided.isQuick ? null : feelFor, value)
				}
				onClose={() => setFeelFor(null)}
			/>
		</View>
	);
}
