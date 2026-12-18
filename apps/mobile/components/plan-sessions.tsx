import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { ChevronRight, ClipboardList, InfoIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CuesSheet, type CuesSlot } from "@/components/cues-sheet";
import { SectionLabel, StartButton } from "@/components/home-section";
import { Text } from "@/components/ui/text";
import { withMovementSettings } from "@/lib/movement-settings";
import {
	activeDays,
	type CadenceProgram,
	type DayKey,
} from "@/lib/pathway/model";
import { currentPathways, stageLinks } from "@/lib/pathway/overview";
import {
	cadenceShortText,
	executionModeText,
	planDayGroups,
	type PlanDayRow,
} from "@/lib/plan/plan-tab";
import { hasCues } from "@/lib/program/cues";
import { slotDoseLine } from "@/lib/program/dose-text";
import { useMovementSettings } from "@/lib/queries/movements";
import { useProgramDays, type DayDetail } from "@/lib/queries/programs";
import type { PathwayDetail } from "@/lib/queries/types";
import { useStartSession } from "@/lib/session/use-start-session";
import { useThemeColors } from "@/lib/theme";

// One program day: its name, cadence and mode, the stages it belongs to when it is not done now, and
// « Démarrer », which starts a session of this day as the home screen does; then each exercise with its
// dose; an exercise opens its « Consignes »
function DayCard(props: {
	row: PlanDayRow;
	detail: DayDetail | undefined;
	isLoading: boolean;
	showProgram: boolean;
	onOpenCues: (title: string, slot: CuesSlot) => void;
	/** The day being started on this screen; undefined when nothing is starting */
	pendingDayId: string | null | undefined;
	onStart: () => void;
}) {
	const colors = useThemeColors();
	const movementSettings = useMovementSettings();
	const day = props.row.day;
	const meta = [
		cadenceShortText(day.cadence, day.count, day.minGapHours),
		props.detail ? executionModeText(props.detail.execution_mode) : null,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<View className="rounded-card bg-surface px-4">
			<View className="flex-row items-center gap-3 py-3">
				<View className="flex-1 gap-0.5">
					{props.showProgram && (
						<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
							{day.programName}
						</Text>
					)}
					<Text className="text-lg font-semibold" accessibilityRole="header">
						{day.name}
					</Text>
					<Text className="text-sm text-muted">{meta}</Text>
					{props.row.stageNames.length > 0 && (
						<Text className="text-sm text-muted">
							{props.row.stageNames.length > 1 ? "Étapes" : "Étape"} :{" "}
							{props.row.stageNames.join(", ")}
						</Text>
					)}
				</View>
				<StartButton
					label="Démarrer"
					variant="secondary"
					accessibilityLabel={`Démarrer ${day.name}`}
					isPending={props.pendingDayId === day.id}
					isDisabled={props.pendingDayId !== undefined}
					onPress={props.onStart}
				/>
			</View>
			{!props.detail ? (
				<Text className="border-t border-border py-3 text-sm text-muted">
					{props.isLoading ? "Chargement…" : "Exercices indisponibles."}
				</Text>
			) : props.detail.slots.length === 0 ? (
				<Text className="border-t border-border py-3 text-sm text-muted">
					Aucun exercice ce jour-là.
				</Text>
			) : (
				props.detail.slots.map((slot) => {
					const movement = withMovementSettings(
						slot.movement,
						movementSettings.data ?? new Map(),
					);
					const dose = slotDoseLine(slot, movement.measure, {
						unilateral: movement.unilateral,
					});
					const withCues = hasCues(slot.cues, slot.note);
					return (
						<Pressable
							key={slot.id}
							onPress={() =>
								props.onOpenCues(movement.name, {
									cues: slot.cues,
									note: slot.note,
									dose,
								})
							}
							accessibilityRole="button"
							accessibilityLabel={`${movement.name}, ${dose}`}
							accessibilityHint="Ouvre les consignes"
							className="flex-row items-center gap-3 border-t border-border py-3 active:opacity-70"
						>
							<View className="flex-1 gap-0.5">
								<Text className="text-base">{movement.name}</Text>
								<Text className="text-sm text-muted">{dose}</Text>
							</View>
							{withCues ? (
								<InfoIcon size={18} color={colors.brand} />
							) : (
								<ChevronRight size={16} color={colors.mutedForeground} />
							)}
						</Pressable>
					);
				})
			)}
		</View>
	);
}

// The « Séances » view of Mon plan: the plan's program days to do now (linked to no stage, or to a
// current one), each with « Démarrer » and its exercises and their dose. « Voir les autres étapes » shows the days of
// the stages that are not current, below.
export function PlanSessions(props: {
	programs: CadenceProgram[];
	/** Every pathway of the user: a day linked to a stage is done only while that stage is current */
	pathways: PathwayDetail[];
	today: DayKey;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const startSession = useStartSession();
	const [showOthers, setShowOthers] = useState(false);
	const [cues, setCues] = useState<{ title: string; slot: CuesSlot } | null>(
		null,
	);

	const links = stageLinks(props.pathways, props.today);
	const groups = planDayGroups({
		days: activeDays(props.programs),
		stageDays: links.stageDays,
		states: links.states,
		stages: currentPathways(props.pathways).flatMap((pathway) =>
			[...pathway.stages].sort((a, b) => a.position - b.position),
		),
	});
	const shown = [...groups.current, ...(showOthers ? groups.others : [])];
	const details = useProgramDays(shown.map((row) => row.day.id));
	const showProgram = new Set(shown.map((row) => row.day.programId)).size > 1;

	const card = (row: PlanDayRow) => (
		<DayCard
			key={row.day.id}
			row={row}
			detail={(details.data ?? []).find((item) => item.id === row.day.id)}
			isLoading={details.isLoading}
			showProgram={showProgram}
			onOpenCues={(title, slot) => setCues({ title, slot })}
			pendingDayId={startSession.pendingDayId}
			onStart={() => startSession.start({ id: row.day.id, name: row.day.name })}
		/>
	);

	return (
		<>
			{groups.current.length === 0 && groups.others.length === 0 ? (
				<View className="gap-3 rounded-card bg-surface p-4">
					<Text className="text-muted">
						Ce plan n’a pas encore de jour d’entraînement.
					</Text>
					<Button onPress={() => router.push("/program")}>
						<Button.Label>Écrire mon programme</Button.Label>
					</Button>
				</View>
			) : (
				<View className="gap-3">
					<SectionLabel label="En ce moment" />
					{groups.current.length === 0 ? (
						<Text className="px-1 text-sm text-muted">
							Aucun jour pour l’étape en cours.
						</Text>
					) : (
						groups.current.map(card)
					)}
				</View>
			)}

			{groups.others.length > 0 && (
				<View className="gap-3">
					<Button
						variant="ghost"
						size="sm"
						className="self-start"
						onPress={() => setShowOthers((value) => !value)}
						accessibilityState={{ expanded: showOthers }}
					>
						<Button.Label>
							{showOthers
								? "Masquer les autres étapes"
								: `Voir les autres étapes (${groups.others.length} ${groups.others.length > 1 ? "jours" : "jour"})`}
						</Button.Label>
					</Button>
					{showOthers && (
						<>
							<SectionLabel label="Autres étapes" />
							{groups.others.map(card)}
						</>
					)}
				</View>
			)}

			<Pressable
				onPress={() => router.push("/program")}
				accessibilityRole="button"
				className="min-h-14 flex-row items-center gap-3 rounded-card bg-surface px-4 py-3 active:opacity-70"
			>
				<ClipboardList size={22} color={colors.foreground} />
				<Text className="flex-1 text-base">Modifier le programme</Text>
				<ChevronRight size={16} color={colors.mutedForeground} />
			</Pressable>

			<CuesSheet
				title={cues?.title ?? ""}
				slot={cues?.slot ?? null}
				onClose={() => setCues(null)}
			/>
		</>
	);
}
