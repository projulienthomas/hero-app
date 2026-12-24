import { differenceInCalendarDays } from "date-fns";
import { ChevronDown, ChevronRight, Plus } from "lucide-react-native";
import React, { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import {
	lastSessionByDay,
	nextProgramDay,
	sessionPrograms,
} from "@/lib/program/rotation";
import { useActiveProgram, usePrograms } from "@/lib/queries/programs";
import { useProgramDaySessions } from "@/lib/queries/sessions";
import { useStartSession } from "@/lib/session/use-start-session";
import { cn } from "@/lib/utils";
import { useThemeColors } from "@/lib/theme";

// "aujourd'hui", "hier", "il y a 3 j": how long ago a day was last done
function daysAgo(date: string) {
	const days = differenceInCalendarDays(new Date(), new Date(date));
	if (days <= 0) return "aujourd’hui";
	if (days === 1) return "hier";
	return `il y a ${days} j`;
}

type DayChoice = {
	id: string;
	name: string;
	position: number;
	slotCount: number;
};

// The days of one program to start a session from, its next day marked. Each program has its own next
// day, from its own sessions.
function ProgramDayChoices(props: {
	days: DayChoice[];
	onPick: (day: DayChoice) => void;
}) {
	const daySessions = useProgramDaySessions(props.days.map((d) => d.id));
	// The day after the last one done, in the program's order
	const nextDayId = daySessions.data
		? nextProgramDay(props.days, daySessions.data)
		: null;
	const lastDone = lastSessionByDay(props.days, daySessions.data ?? []);

	return (
		<View className="gap-2">
			{props.days.map((day) => {
				const isNext = day.id === nextDayId;
				const last = lastDone.get(day.id);
				return (
					<Pressable
						key={day.id}
						onPress={() => props.onPick(day)}
						accessibilityRole="button"
						accessibilityHint={
							isNext ? "Séance suivante du programme" : undefined
						}
						className={cn(
							"flex-row items-center justify-between gap-3 rounded-md border bg-surface px-4 py-3 active:opacity-70",
							isNext ? "border-accent" : "border-border",
						)}
					>
						<View className="flex-1 gap-0.5">
							<View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
								<Text className="shrink text-lg font-medium text-foreground">
									{day.name}
								</Text>
								{isNext && (
									<View className="rounded-full bg-accent px-2 py-0.5">
										<Text className="text-xs font-medium text-accent-foreground">
											Suivante
										</Text>
									</View>
								)}
							</View>
							<Text className="text-sm text-muted">
								{last ? `Dernière : ${daysAgo(last)}` : "Pas encore faite"}
							</Text>
						</View>
						<Text className="text-sm text-muted">
							{day.slotCount} exercice
							{day.slotCount > 1 ? "s" : ""}
						</Text>
					</Pressable>
				);
			})}
		</View>
	);
}

/**
 * The "+" of the header of Progrès → Séances: opens the new session sheet. The screen keeps the sheet's state, since
 * the header and the screen's content are rendered apart.
 */
export function NewSessionHeaderButton(props: { onPress: () => void }) {
	const themeColors = useThemeColors();
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityLabel="Nouvelle séance"
			hitSlop={8}
			className="items-center justify-center px-1 active:opacity-70"
		>
			<Plus color={themeColors.foreground} size={24} strokeWidth={2} />
		</Pressable>
	);
}

/** The sheet to start a session: a day of the active program, of another program, or a free session */
export function NewSessionSheet(props: {
	isOpen: boolean;
	onClose: () => void;
}) {
	const activeProgram = useActiveProgram();
	const programs = usePrograms();
	const startSession = useStartSession();
	const themeColors = useThemeColors();
	// The database never lets an archived program be the active one; a copy kept on the device might
	const program = activeProgram.data?.archived_at ? null : activeProgram.data;
	const days: DayChoice[] = (program?.program_days ?? []).map((day) => ({
		id: day.id,
		name: day.name,
		position: day.position,
		slotCount: day.slots.length,
	}));
	// The user's other current programs: a session can start from one of their days, the active program
	// stays. Archived programs are never offered.
	const otherPrograms = sessionPrograms(
		programs.data ?? [],
		program?.id ?? null,
	).others;
	const isLoading = startSession.isPending;
	const [expandedProgramId, setExpandedProgramId] = useState<string | null>(
		null,
	);
	const iconColor = themeColors.mutedForeground;

	// day null: a free session outside the program. The native sheet stays presented over the next
	// screen unless it is closed first. While the session is created the sheet cannot be dismissed: the
	// session is created anyway, and it opens once created.
	const handleCreateSession = (day: { id: string; name: string } | null) =>
		startSession.start(day, { onStarted: props.onClose });

	return (
		<Sheet
			isOpen={props.isOpen}
			isDismissible={!isLoading}
			onClose={() => {
				// Reopened, the sheet starts with every other program folded
				setExpandedProgramId(null);
				props.onClose();
			}}
			contentContainerStyle={{ padding: 16, flexGrow: 1 }}
		>
			{/* While the session is created the list stays, dimmed and inert: swapping it for a spinner
			    shrank the sheet, which fits its content, and grew it back as it closed */}
			<View>
				<View className="mb-1 flex-row items-center justify-between gap-3">
					<Text className="flex-1 text-xl font-semibold text-foreground">
						Nouvelle séance
					</Text>
					{isLoading && (
						<ActivityIndicator accessibilityLabel="Création de la séance" />
					)}
				</View>
				{program && (
					<Text className="text-sm text-muted mb-4">{program.name}</Text>
				)}
				<View
					pointerEvents={isLoading ? "none" : "auto"}
					// Inert for VoiceOver and TalkBack too
					accessibilityElementsHidden={isLoading}
					importantForAccessibility={isLoading ? "no-hide-descendants" : "auto"}
					className={cn("gap-2", isLoading && "opacity-50")}
				>
					{days.length > 0 && (
						<ProgramDayChoices days={days} onPick={handleCreateSession} />
					)}
					{otherPrograms.length > 0 && (
						<Text className="mt-2 text-sm text-muted">
							{program ? "Autres programmes" : "Programmes"}
						</Text>
					)}
					{otherPrograms.map((other) => {
						const expanded = other.id === expandedProgramId;
						const Chevron = expanded ? ChevronDown : ChevronRight;
						return (
							<View key={other.id} className="gap-2">
								<Pressable
									onPress={() =>
										setExpandedProgramId(expanded ? null : other.id)
									}
									accessibilityRole="button"
									accessibilityState={{ expanded }}
									className="flex-row items-center justify-between rounded-md border border-border px-4 py-3 active:opacity-70"
								>
									<Text className="flex-1 text-base text-foreground">
										{other.name}
									</Text>
									<Chevron size={18} color={iconColor} />
								</Pressable>
								{expanded && other.program_days.length > 0 && (
									<ProgramDayChoices
										days={other.program_days.map((day) => ({
											id: day.id,
											name: day.name,
											position: day.position,
											slotCount: day.slots[0]?.count ?? 0,
										}))}
										onPick={handleCreateSession}
									/>
								)}
							</View>
						);
					})}
					<Pressable
						onPress={() => handleCreateSession(null)}
						className="rounded-md border border-dashed border-border px-4 py-3 active:opacity-70"
					>
						<Text className="text-base text-muted">
							Séance libre, hors programme
						</Text>
					</Pressable>
				</View>
			</View>
		</Sheet>
	);
}
