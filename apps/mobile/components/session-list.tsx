import { useRouter } from "expo-router";
import { ChevronDown, ChevronUp, InfoIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CuesSheet, type CuesSlot } from "@/components/cues-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { withMovementSettings } from "@/lib/movement-settings";
import type { ActiveDay } from "@/lib/pathway/model";
import { dayCadenceText } from "@/lib/plan/plan-tab";
import { hasCues } from "@/lib/program/cues";
import { slotDoseLine } from "@/lib/program/dose-text";
import { useMovementSettings } from "@/lib/queries/movements";
import { useProgramDays, type DayDetail } from "@/lib/queries/programs";
import { useStartSession } from "@/lib/session/use-start-session";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

export type SessionListItem = {
	day: ActiveDay;
	label: string;
	/** « 6 faites sur 10 prévues », shown once the session is open */
	progress?: string | null;
};

// The exercises of an open session: each with its dose; its name opens the exercise, the « i » its
// « Consignes »
function Exercises(props: {
	detail: DayDetail | undefined;
	isLoading: boolean;
	onOpenCues: (title: string, slot: CuesSlot) => void;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const movementSettings = useMovementSettings();
	if (!props.detail) {
		return (
			<Text className="py-2 text-sm text-muted">
				{props.isLoading ? "Chargement…" : "Exercices indisponibles."}
			</Text>
		);
	}
	if (props.detail.slots.length === 0) {
		return (
			<Text className="py-2 text-sm text-muted">
				Pas encore d’exercice dans cette séance.
			</Text>
		);
	}
	return props.detail.slots.map((slot) => {
		const movement = withMovementSettings(
			slot.movement,
			movementSettings.data ?? new Map(),
		);
		const dose = slotDoseLine(slot, movement.measure, {
			unilateral: movement.unilateral,
		});
		return (
			<View key={slot.id} className="flex-row items-center gap-2">
				<Pressable
					onPress={() =>
						router.push({
							pathname: "/(protected)/movement/[id]",
							params: { id: movement.id },
						})
					}
					accessibilityRole="button"
					accessibilityLabel={`${movement.name}, ${dose}`}
					accessibilityHint="Ouvre l’exercice"
					className="min-h-11 flex-1 justify-center py-1.5 active:opacity-70"
				>
					<Text className="text-base">{movement.name}</Text>
					<Text className="text-sm text-muted">{dose}</Text>
				</Pressable>
				{hasCues(slot.cues, slot.note) && (
					<Pressable
						onPress={() =>
							props.onOpenCues(movement.name, {
								cues: slot.cues,
								note: slot.note,
								dose,
							})
						}
						accessibilityRole="button"
						accessibilityLabel={`Consignes de ${movement.name}`}
						className="h-11 w-11 items-center justify-center active:opacity-70"
					>
						<InfoIcon size={20} color={colors.brand} />
					</Pressable>
				)}
			</View>
		);
	});
}

// Some sessions of the program as rows, each with how often it comes. A tap opens its exercises and
// « Commencer cette séance »; looking starts nothing. Used by the Programme tab and a stage's screen.
export function SessionList(props: { items: SessionListItem[] }) {
	const colors = useThemeColors();
	const startSession = useStartSession();
	// Read with the list, so opening a session shows its exercises at once
	const details = useProgramDays(props.items.map((item) => item.day.id));
	const [openIds, setOpenIds] = useState<string[]>([]);
	const [cues, setCues] = useState<{ title: string; slot: CuesSlot } | null>(
		null,
	);

	const toggle = (id: string) =>
		setOpenIds((current) =>
			current.includes(id)
				? current.filter((item) => item !== id)
				: [...current, id],
		);

	return (
		<View>
			{props.items.map((item, index) => {
				const day = item.day;
				const isOpen = openIds.includes(day.id);
				const cadence = dayCadenceText(day);
				const Chevron = isOpen ? ChevronUp : ChevronDown;
				return (
					<View
						key={day.id}
						className={cn(index > 0 && "border-t border-border")}
					>
						<Pressable
							onPress={() => toggle(day.id)}
							accessibilityRole="button"
							accessibilityLabel={`${item.label}, ${cadence}`}
							accessibilityState={{ expanded: isOpen }}
							accessibilityHint={
								isOpen ? "Masque les exercices" : "Montre les exercices"
							}
							className="min-h-14 flex-row items-center gap-3 py-2.5 active:opacity-70"
						>
							<View className="flex-1 gap-0.5">
								<Text className="text-base">{item.label}</Text>
								<Text className="text-sm text-muted">{cadence}</Text>
							</View>
							<Chevron size={18} color={colors.mutedForeground} />
						</Pressable>
						{isOpen && (
							<View className="pb-4">
								<Exercises
									detail={(details.data ?? []).find(
										(detail) => detail.id === day.id,
									)}
									isLoading={details.isLoading}
									onOpenCues={(title, slot) => setCues({ title, slot })}
								/>
								{item.progress ? (
									<Text className="pt-1 text-sm text-muted">
										{item.progress}
									</Text>
								) : null}
								<Button
									size="sm"
									variant="secondary"
									className="mt-2 self-start"
									isPending={startSession.pendingDayId === day.id}
									isDisabled={
										startSession.pendingDayId !== undefined &&
										startSession.pendingDayId !== day.id
									}
									accessibilityLabel={`Commencer ${item.label}`}
									onPress={() =>
										startSession.start({ id: day.id, name: day.name })
									}
								>
									<Button.Label>Commencer cette séance</Button.Label>
								</Button>
							</View>
						)}
					</View>
				);
			})}
			<CuesSheet
				title={cues?.title ?? ""}
				slot={cues?.slot ?? null}
				onClose={() => setCues(null)}
			/>
		</View>
	);
}
