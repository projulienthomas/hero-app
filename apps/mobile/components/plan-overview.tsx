import { type Href, useRouter } from "expo-router";
import {
	AlertTriangle,
	Check,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	Flag,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";

import { Disclosure } from "@/components/disclosure";
import type { PathwayWithOverview } from "@/components/pathway-summary";
import { PathwayTimeline } from "@/components/pathway-timeline";
import { SectionTitle } from "@/components/section-title";
import { SessionList, type SessionListItem } from "@/components/session-list";
import { StartPathway } from "@/components/start-pathway";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { ActiveDay, DayKey } from "@/lib/pathway/model";
import type { TimelineSegment } from "@/lib/pathway/position";
import { pathwaySizeText } from "@/lib/pathway/start";
import {
	conditionCount,
	conditionsText,
	dayNameInStage,
	namesText,
	placeText,
	stageTimeText,
	stageWords,
	toNextText,
	totalLengthText,
	type OutsideDay,
} from "@/lib/plan/plan-tab";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** The journal and the sessions the conditions are counted from: nothing is counted before « ready » */
export type JournalReading = "loading" | "ready" | "failed";

/** Where a pathway opens: its current stage, else the pathway */
const hrefOf = (item: PathwayWithOverview): Href =>
	item.overview.state.stageId
		? `/stage/${item.overview.state.stageId}`
		: `/pathway/${item.pathway.id}`;

// The mark of a stage on the rail: its number, or a check once it is behind
function RailMark(props: { number: number; state: TimelineSegment["state"] }) {
	const colors = useThemeColors();
	return (
		<View
			className={cn(
				"h-8 w-8 items-center justify-center rounded-full",
				props.state === "past" && "bg-accent-soft",
				props.state === "current" && "bg-accent",
				(props.state === "upcoming" || props.state === "skipped") &&
					"border border-muted/50",
			)}
		>
			{props.state === "past" ? (
				<Check size={16} color={colors.brand} strokeWidth={2.5} />
			) : (
				<Text
					className={cn(
						"text-sm font-semibold",
						props.state === "current" ? "text-accent-foreground" : "text-muted",
					)}
					maxFontSizeMultiplier={1.2}
				>
					{props.number}
				</Text>
			)}
		</View>
	);
}

// One step of the rail: its mark, the line down to the next one, and its content on the right
function RailRow(props: {
	mark: ViewProps["children"];
	/** The line under the mark: done, still ahead, or none after the last step */
	line: "done" | "ahead" | "none";
	children: ViewProps["children"];
}) {
	return (
		<View className="flex-row gap-3">
			<View className="items-center">
				{props.mark}
				{props.line !== "none" && (
					<View
						className={cn(
							"my-1 w-0.5 flex-1 rounded-full",
							props.line === "done" ? "bg-accent" : "bg-border",
						)}
					/>
				)}
			</View>
			<View className={cn("flex-1", props.line !== "none" && "pb-6")}>
				{props.children}
			</View>
		</View>
	);
}

// The current stage, open: its time, its sessions, and what is left before the next one. The app's
// proposal and a watch rule that holds show here; both open the stage, where the user decides.
function CurrentStage(props: {
	item: PathwayWithOverview;
	segment: TimelineSegment;
	sessions: SessionListItem[];
	reading: JournalReading;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const { state, evaluation, proposal } = props.item.overview;
	const open = () => router.push(`/stage/${props.segment.stageId}`);
	const watch =
		proposal?.kind === "alert" || proposal?.kind === "retreat"
			? proposal.reasons[0]
			: null;
	const isReady = proposal?.kind === "advance";
	const total = evaluation?.total ?? 0;
	const met = evaluation?.met ?? 0;

	return (
		<View className="rounded-card bg-surface p-4">
			<View className="self-start rounded-full bg-accent-soft px-2.5 py-1">
				<Text className="text-xs font-semibold text-accent">Tu es ici</Text>
			</View>
			<Text className="mt-2 text-xl font-semibold" accessibilityRole="header">
				{props.segment.name}
			</Text>
			<Text className="mt-0.5 text-sm text-muted">
				{stageTimeText(props.segment, state.daysInStage)}
			</Text>

			<View className="mt-2">
				{props.sessions.length > 0 ? (
					<SessionList items={props.sessions} />
				) : (
					<Text className="py-2 text-sm text-muted">
						Pas de séance prévue ici.
					</Text>
				)}
			</View>

			{watch && (
				<Pressable
					onPress={open}
					accessibilityRole="button"
					accessibilityLabel={`Point de vigilance : ${watch}`}
					className="mb-3 mt-1 flex-row items-center gap-3 rounded-xl bg-warning-soft p-3 active:opacity-70"
				>
					<AlertTriangle size={18} color={colors.warningText} />
					<Text className="flex-1 text-sm">{watch}</Text>
					<ChevronRight size={16} color={colors.mutedForeground} />
				</Pressable>
			)}

			<Pressable
				onPress={open}
				accessibilityRole="button"
				accessibilityHint="Ouvre le détail"
				className="min-h-14 flex-row items-center gap-3 border-t border-border pt-3 active:opacity-70"
			>
				<View className="flex-1 gap-1">
					<Text className="text-base font-medium">Pour passer à la suite</Text>
					<Text className="text-sm text-muted">
						{props.reading === "ready"
							? toNextText({ met, total, proposal })
							: props.reading === "loading"
								? "…"
								: "Pas disponible pour l’instant."}
					</Text>
					{total > 0 && (
						<View className="mt-1 h-1.5 overflow-hidden rounded-full bg-default">
							<View
								className="h-full rounded-full bg-accent"
								style={{
									width:
										props.reading === "ready" ? `${(met / total) * 100}%` : 0,
								}}
							/>
						</View>
					)}
				</View>
				<ChevronRight size={18} color={colors.mutedForeground} />
			</Pressable>
			{isReady && (
				<Button className="mt-3" onPress={open}>
					<Button.Label>Passer à la suite</Button.Label>
				</Button>
			)}
		</View>
	);
}

// Another stage, closed: how long it lasts and what is done in it. A tap opens its sessions.
function OtherStage(props: {
	segment: TimelineSegment;
	sessions: SessionListItem[];
	/** How many conditions lead to the next stage */
	conditions: number;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const Chevron = isOpen ? ChevronUp : ChevronDown;
	const time = stageTimeText(props.segment, null);
	const what = namesText(props.sessions.map((session) => session.label));

	return (
		<View className="gap-3">
			<Pressable
				onPress={() => setIsOpen((value) => !value)}
				accessibilityRole="button"
				accessibilityLabel={[props.segment.name, time, what]
					.filter(Boolean)
					.join(", ")}
				accessibilityState={{ expanded: isOpen }}
				className="min-h-11 flex-row items-start gap-3 pt-1 active:opacity-70"
			>
				<View className="flex-1 gap-0.5">
					<Text className="text-base font-medium">{props.segment.name}</Text>
					<Text className="text-sm text-muted">{time}</Text>
					{what && !isOpen && (
						<Text className="text-sm text-muted" numberOfLines={2}>
							{what}
						</Text>
					)}
				</View>
				<View className="pt-0.5">
					<Chevron size={18} color={colors.mutedForeground} />
				</View>
			</Pressable>
			{isOpen && (
				<View className="rounded-card bg-surface px-4">
					{props.sessions.length > 0 && <SessionList items={props.sessions} />}
					<Pressable
						onPress={() => router.push(`/stage/${props.segment.stageId}`)}
						accessibilityRole="button"
						accessibilityHint="Ouvre le détail"
						className={cn(
							"min-h-14 flex-row items-center gap-3 py-3 active:opacity-70",
							props.sessions.length > 0 && "border-t border-border",
						)}
					>
						<View className="flex-1 gap-0.5">
							<Text className="text-base font-medium">
								Pour passer à la suite
							</Text>
							<Text className="text-sm text-muted">
								{conditionsText(props.conditions)}
							</Text>
						</View>
						<ChevronRight size={18} color={colors.mutedForeground} />
					</Pressable>
				</View>
			)}
		</View>
	);
}

/** A row that opens another screen */
function LinkRow(props: {
	label: string;
	detail?: string;
	isFirst: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={cn(
				"min-h-14 flex-row items-center gap-3 py-3 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			<View className="flex-1 gap-0.5">
				<Text className="text-base">{props.label}</Text>
				{props.detail && (
					<Text className="text-sm text-muted">{props.detail}</Text>
				)}
			</View>
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The whole main pathway from top to bottom: where the user stands, then every stage on a rail, the
// current one open, the others closed, down to the end of the program
function WholeProgram(props: {
	item: PathwayWithOverview;
	days: ActiveDay[];
	goal: string | null;
	today: DayKey;
	reading: JournalReading;
}) {
	const colors = useThemeColors();
	const { pathway, overview } = props.item;
	const segments = overview.segments;
	const state = overview.state;
	const total = totalLengthText(pathway.stages);
	const isBehind = (segment: TimelineSegment) =>
		segment.state === "past" || segment.state === "skipped";
	const sessionsOf = (segment: TimelineSegment): SessionListItem[] => {
		const ids =
			pathway.stages.find((stage) => stage.id === segment.stageId)?.day_ids ??
			[];
		return props.days
			.filter((day) => ids.includes(day.id))
			.map((day) => ({ day, label: dayNameInStage(day.name, segment.name) }));
	};

	return (
		<>
			<View className="gap-3 px-1">
				<View className="gap-1">
					<Text className="text-sm text-muted">{pathway.name}</Text>
					<Text className="text-2xl font-semibold" accessibilityRole="header">
						{placeText(pathway.stages, state)}
					</Text>
					{state.status === "not_started" && (
						<Text className="text-sm text-muted">
							{pathwaySizeText(pathway.stages)}
						</Text>
					)}
					{props.goal && (
						<Text className="text-sm text-muted">Objectif : {props.goal}</Text>
					)}
				</View>
				{state.status === "active" && (
					<View
						accessibilityElementsHidden
						importantForAccessibility="no-hide-descendants"
					>
						<PathwayTimeline segments={segments} compact />
					</View>
				)}
			</View>

			<View>
				{segments.map((segment, index) => (
					<RailRow
						key={segment.stageId}
						mark={<RailMark number={index + 1} state={segment.state} />}
						line={isBehind(segment) ? "done" : "ahead"}
					>
						{segment.state === "current" ? (
							<CurrentStage
								item={props.item}
								segment={segment}
								sessions={sessionsOf(segment)}
								reading={props.reading}
							/>
						) : (
							<OtherStage
								segment={segment}
								sessions={sessionsOf(segment)}
								conditions={conditionCount(
									pathway.criteria,
									pathway.groups,
									segment.stageId,
								)}
							/>
						)}
					</RailRow>
				))}
				<RailRow
					line="none"
					mark={
						<View
							className={cn(
								"h-8 w-8 items-center justify-center rounded-full",
								state.status === "finished"
									? "bg-accent"
									: "border border-muted/50",
							)}
						>
							<Flag
								size={15}
								color={
									state.status === "finished"
										? colors.accentForeground
										: colors.mutedForeground
								}
							/>
						</View>
					}
				>
					<View className="gap-0.5 pt-1">
						<Text className="text-base font-medium">Fin du programme</Text>
						{total && <Text className="text-sm text-muted">{total}</Text>}
					</View>
				</RailRow>
			</View>

			{/* Under the stages: the whole program is seen before the one tap that commits */}
			{state.status === "not_started" && (
				<StartPathway pathway={pathway} today={props.today} hideName />
			)}
		</>
	);
}

// The Programme tab: the whole program on one screen, from its first stage to its end, with where the
// user is in it. Under it, closed: what runs beside it and the sessions of no stage; then the way to
// the journal, the progress, the settings and what changes the program.
export function PlanOverview(props: {
	main: PathwayWithOverview | null;
	tracks: PathwayWithOverview[];
	/** Every day of the programs not archived */
	days: ActiveDay[];
	outside: OutsideDay[];
	goal: string | null;
	today: DayKey;
	reading: JournalReading;
}) {
	const router = useRouter();
	const main = props.main?.pathway.stages.length ? props.main : null;
	const outside = props.outside.map(({ day, label }) => ({ day, label }));

	return (
		<>
			{main ? (
				<WholeProgram
					item={main}
					days={props.days}
					goal={props.goal}
					today={props.today}
					reading={props.reading}
				/>
			) : outside.length > 0 ? (
				<View className="gap-2">
					<SectionTitle title="Tes séances" />
					<View className="rounded-card bg-surface px-4">
						<SessionList items={outside} />
					</View>
				</View>
			) : (
				<View className="gap-4 rounded-card bg-surface p-4">
					<View className="gap-1">
						<Text className="text-xl font-semibold" accessibilityRole="header">
							Pas encore de programme
						</Text>
						<Text className="text-muted">
							Écris tes séances, ou importe un programme déjà prêt.
						</Text>
					</View>
					<Button onPress={() => router.push("/program")}>
						<Button.Label>Écrire mon programme</Button.Label>
					</Button>
					<Button variant="ghost" onPress={() => router.push("/import")}>
						<Button.Label>Importer un programme</Button.Label>
					</Button>
				</View>
			)}

			{((main && outside.length > 0) || props.tracks.length > 0) && (
				<View className="gap-3">
					{main && outside.length > 0 && (
						<Disclosure
							title={`En plus des ${stageWords(main.pathway.stages).one}s`}
							subtitle={namesText(outside.map((item) => item.label))}
						>
							<SessionList items={outside} />
						</Disclosure>
					)}
					{props.tracks.length > 0 && (
						<Disclosure
							title="En parallèle"
							subtitle={namesText(
								props.tracks.map((item) => item.pathway.name),
							)}
						>
							{props.tracks.map((item, index) => (
								<LinkRow
									key={item.pathway.id}
									label={item.pathway.name}
									detail={placeText(item.pathway.stages, item.overview.state)}
									isFirst={index === 0}
									onPress={() => router.push(hrefOf(item))}
								/>
							))}
						</Disclosure>
					)}
				</View>
			)}

			<View className="gap-2">
				<SectionTitle title="Suivre" />
				<View className="rounded-card bg-surface px-4">
					<LinkRow
						label="Journal"
						detail="Ce que tu notes, jour par jour"
						isFirst
						onPress={() => router.push("/journal")}
					/>
					<LinkRow
						label="Progrès et bilans"
						detail="Résumé de la semaine, séances faites"
						isFirst={false}
						onPress={() => router.push("/progress")}
					/>
					<LinkRow
						label="Courbes"
						detail="L’évolution de ce que tu notes"
						isFirst={false}
						onPress={() => router.push("/journal-charts")}
					/>
				</View>
			</View>

			<View className="gap-2">
				<SectionTitle title="Régler" />
				<View className="rounded-card bg-surface px-4">
					<LinkRow
						label="Séances et exercices"
						isFirst
						onPress={() => router.push("/program")}
					/>
					<LinkRow
						label={
							main
								? `${stageWords(main.pathway.stages).title}s et dates`
								: "Étapes et dates"
						}
						isFirst={false}
						onPress={() => router.push("/pathways")}
					/>
					<LinkRow
						label="Objectifs"
						isFirst={false}
						onPress={() => router.push("/plans")}
					/>
					<LinkRow
						label="Réglages"
						isFirst={false}
						onPress={() => router.push("/settings")}
					/>
				</View>
			</View>
		</>
	);
}

// The shape of the tab while the program is read for the first time
export function PlanOverviewSkeleton() {
	return (
		<View
			className="gap-6"
			accessible
			accessibilityLabel="Chargement du programme"
		>
			<View className="gap-3 px-1">
				<View className="h-4 w-28 rounded-full bg-default" />
				<View className="h-7 w-60 rounded-full bg-default" />
				<View className="h-2 rounded-full bg-default" />
			</View>
			<View className="flex-row gap-3">
				<View className="h-8 w-8 rounded-full bg-default" />
				<View className="h-80 flex-1 rounded-card bg-surface" />
			</View>
			{[1, 2].map((key) => (
				<View key={key} className="flex-row gap-3">
					<View className="h-8 w-8 rounded-full bg-default" />
					<View className="flex-1 gap-2 pt-1">
						<View className="h-5 w-48 rounded-full bg-default" />
						<View className="h-4 w-36 rounded-full bg-default" />
					</View>
				</View>
			))}
		</View>
	);
}
