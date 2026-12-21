import {
	AlertTriangle,
	Check,
	ChevronDown,
	ChevronRight,
	Clock,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";

import { SectionLabel } from "@/components/home-section";
import { RoutineDone } from "@/components/routine-done";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { aboutText, journalMinutes } from "@/lib/dashboard/duration";
import { clockText } from "@/lib/pathway/cadence";
import {
	availableText,
	EVENING_START_HOUR,
	JOURNAL_TITLE,
	journalText,
	occurrenceText,
	type DoneItem,
	type HomeTask,
} from "@/lib/pathway/home";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** What a task needs besides itself to be written */
export type TaskContext = {
	now: Date;
	/** The names two tasks share: those also say their program */
	shared: Set<string>;
	/** The minutes of a program day; null while unknown */
	minutesOf: (dayId: string) => number | null;
};

export const taskKey = (task: HomeTask) =>
	task.kind === "day"
		? task.item.dayId
		: task.kind === "next"
			? task.day.id
			: task.kind === "journal"
				? task.journal.moment
				: task.sessionId;

const isWaiting = (task: HomeTask) =>
	task.kind === "day" && task.item.status === "waiting";

function titleOf(task: HomeTask): string {
	if (task.kind === "day") return task.item.name;
	if (task.kind === "next") return task.day.name;
	return task.kind === "resume"
		? task.name
		: JOURNAL_TITLE[task.journal.moment];
}

/** The sentence under a task's name: how long it takes, which one it is, its program when needed */
function detailOf(task: HomeTask, context: TaskContext): string {
	if (task.kind === "resume") {
		return `Commencée à ${clockText(new Date(task.startedAt))}`;
	}
	if (task.kind === "journal") {
		const left = task.journal.total - task.journal.filled;
		const isTonight =
			task.journal.moment === "evening" &&
			context.now.getHours() < EVENING_START_HOUR;
		return `${isTonight ? "Ce soir" : aboutText(journalMinutes(left))} · ${journalText(task.journal)}`;
	}
	const day =
		task.kind === "day"
			? { id: task.item.dayId, program: task.item.programName }
			: { id: task.day.id, program: task.day.programName };
	const minutes = context.minutesOf(day.id);
	const availableAt =
		task.kind === "day" && isWaiting(task) ? task.item.availableAt : null;
	return [
		availableAt !== null
			? `À partir de ${availableText(availableAt, context.now).replace(/^à /, "")}`
			: minutes !== null
				? aboutText(minutes)
				: null,
		task.kind === "day" ? occurrenceText(task.item) : null,
		context.shared.has(titleOf(task)) ? day.program : null,
	]
		.filter(Boolean)
		.join(" · ");
}

function Card(props: { children: ViewProps["children"] }) {
	return (
		<View className="gap-5 rounded-card bg-surface p-5">{props.children}</View>
	);
}

// « Maintenant »: the one thing to do, and the only filled button of the screen. For a program day the
// action is components/routine-done.tsx: « Fait comme prévu » for a routine already known, its sheet
// first otherwise.
export function NowCard(props: {
	task: HomeTask;
	context: TaskContext;
	isPending: boolean;
	onPress: () => void;
}) {
	const task = props.task;
	const title = titleOf(task);
	const detail = detailOf(task, props.context);
	const dayId =
		task.kind === "day"
			? task.item.dayId
			: task.kind === "next"
				? task.day.id
				: null;
	const label =
		task.kind === "resume"
			? "Reprendre"
			: task.kind === "journal"
				? task.journal.filled > 0
					? "Continuer"
					: "Noter maintenant"
				: "Commencer";
	return (
		<Card>
			<View className="gap-1">
				<Text
					className="text-sm font-medium text-accent"
					maxFontSizeMultiplier={1.7}
				>
					{task.kind === "resume" ? "Séance en cours" : "Maintenant"}
				</Text>
				<Text
					className="text-xl font-semibold"
					maxFontSizeMultiplier={1.7}
					numberOfLines={3}
					accessibilityRole="header"
				>
					{title}
				</Text>
				{detail ? (
					<Text className="text-base text-muted" maxFontSizeMultiplier={2}>
						{detail}
					</Text>
				) : null}
			</View>
			{dayId !== null ? (
				<RoutineDone key={dayId} dayId={dayId} />
			) : (
				<Button
					onPress={props.onPress}
					isPending={props.isPending}
					accessibilityLabel={`${label} ${title}`}
				>
					<Button.Label maxFontSizeMultiplier={2}>{label}</Button.Label>
				</Button>
			)}
		</Card>
	);
}

// A watch rule holds: the user's own words, whole, take the place of « Maintenant ». Nothing else can be
// confirmed in one tap while they stand.
export function AlertCard(props: { reason: string; onPress: () => void }) {
	const colors = useThemeColors();
	return (
		<View className="gap-5 rounded-card bg-warning-soft p-5">
			<View className="gap-2">
				<View className="flex-row items-center gap-2">
					<AlertTriangle size={18} color={colors.warningText} />
					<Text
						className="text-sm font-medium text-warning-text"
						accessibilityRole="header"
					>
						À lire avant de continuer
					</Text>
				</View>
				<Text className="text-base font-medium">{props.reason}</Text>
			</View>
			<Button onPress={props.onPress}>
				<Button.Label maxFontSizeMultiplier={2}>Lire la consigne</Button.Label>
			</Button>
		</View>
	);
}

export type GapAnswer = "break" | "unnoted" | "unknown";

// Several days without a trace: one question, never a debt. No answer writes anything.
export function GapCard(props: {
	days: number;
	onAnswer: (answer: GapAnswer) => void;
}) {
	return (
		<Card>
			<View className="gap-1">
				<Text
					className="text-xl font-semibold"
					maxFontSizeMultiplier={1.7}
					accessibilityRole="header"
				>
					{props.days} jours sans note
				</Text>
				<Text className="text-base text-muted">
					As-tu fait tes routines pendant ces jours ?
				</Text>
			</View>
			<View className="gap-2">
				<Button variant="secondary" onPress={() => props.onAnswer("break")}>
					<Button.Label maxFontSizeMultiplier={2}>
						Non, j’ai fait une pause
					</Button.Label>
				</Button>
				<Button variant="secondary" onPress={() => props.onAnswer("unnoted")}>
					<Button.Label maxFontSizeMultiplier={2}>
						Oui, sans les noter
					</Button.Label>
				</Button>
				<Button
					variant="ghost"
					size="sm"
					onPress={() => props.onAnswer("unknown")}
				>
					<Button.Label maxFontSizeMultiplier={2}>Je ne sais plus</Button.Label>
				</Button>
			</View>
		</Card>
	);
}

// Nothing to do now: the day is over, something waits for its hour, nothing is expected, or the user
// stopped there
export function CalmCard(props: {
	title: string;
	detail?: string | null;
	isDone?: boolean;
	action?: { label: string; onPress: () => void };
}) {
	const colors = useThemeColors();
	const Icon = props.isDone ? Check : Clock;
	return (
		<Card>
			<View className="flex-row items-center gap-4" accessible>
				<View
					className={cn(
						"h-10 w-10 items-center justify-center rounded-full",
						props.isDone ? "bg-accent-soft" : "bg-default",
					)}
				>
					<Icon
						size={20}
						color={props.isDone ? colors.brand : colors.mutedForeground}
						strokeWidth={2.25}
					/>
				</View>
				<View className="flex-1 gap-0.5">
					<Text className="text-xl font-semibold" maxFontSizeMultiplier={1.7}>
						{props.title}
					</Text>
					{props.detail ? (
						<Text className="text-base text-muted">{props.detail}</Text>
					) : null}
				</View>
			</View>
			{props.action && (
				<Button variant="secondary" onPress={props.action.onPress}>
					<Button.Label maxFontSizeMultiplier={2}>
						{props.action.label}
					</Button.Label>
				</Button>
			)}
		</Card>
	);
}

function TaskRow(props: {
	task: HomeTask;
	context: TaskContext;
	isFirst: boolean;
	isDisabled: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const title = titleOf(props.task);
	const detail = detailOf(props.task, props.context);
	const waiting = isWaiting(props.task);
	return (
		<Pressable
			onPress={props.onPress}
			disabled={waiting || props.isDisabled}
			accessibilityRole={waiting ? undefined : "button"}
			accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
			className={cn(
				"min-h-14 flex-row items-center gap-3 py-3",
				!props.isFirst && "border-t border-border",
				!waiting && "active:opacity-70",
			)}
		>
			<View className="flex-1 gap-0.5">
				<Text
					maxFontSizeMultiplier={2}
					className={cn("text-base font-medium", waiting && "text-muted")}
					numberOfLines={2}
				>
					{title}
				</Text>
				{detail ? (
					<Text maxFontSizeMultiplier={2} className="text-sm text-muted">
						{detail}
					</Text>
				) : null}
			</View>
			{waiting ? (
				<Clock size={16} color={colors.mutedForeground} />
			) : (
				<ChevronRight size={16} color={colors.mutedForeground} />
			)}
		</Pressable>
	);
}

type TaskListProps = {
	tasks: HomeTask[];
	context: TaskContext;
	isDisabled: boolean;
	onPress: (task: HomeTask) => void;
};

function TaskRows(props: TaskListProps & { isUnderHeader?: boolean }) {
	return props.tasks.map((task, index) => (
		<TaskRow
			key={taskKey(task)}
			task={task}
			context={props.context}
			isFirst={index === 0 && !props.isUnderHeader}
			isDisabled={props.isDisabled}
			onPress={() => props.onPress(task)}
		/>
	));
}

/** What is left of the day, a tap opens it. Hidden when nothing is. */
export function LaterList(props: TaskListProps & { label: string }) {
	if (props.tasks.length === 0) return null;
	return (
		<View className="gap-2">
			<SectionLabel label={props.label} />
			<View className="rounded-card bg-surface px-4">
				<TaskRows {...props} />
			</View>
		</View>
	);
}

/** A row that opens a screen, in a card of its own kind (« Journée difficile ») */
export function LinkRow(props: {
	label: string;
	hint?: string;
	isFirst: boolean;
	/** Folds or unfolds what is under it instead of opening a screen */
	isOpen?: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.isOpen ? ChevronDown : ChevronRight;
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityHint={props.hint}
			accessibilityState={
				props.isOpen === undefined ? undefined : { expanded: props.isOpen }
			}
			className={cn(
				"min-h-14 flex-row items-center gap-3 py-3 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Text maxFontSizeMultiplier={2} className="flex-1 text-base">
				{props.label}
			</Text>
			<Icon size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

/**
 * When the day does not go as planned: « Je n’ai que 3 minutes », « Journée difficile », then what can be
 * done without being expected today, folded. Hidden when none applies.
 */
export function OtherwiseCard(
	props: TaskListProps & {
		onShort: (() => void) | null;
		onHardDay: (() => void) | null;
	},
) {
	const [isOpen, setIsOpen] = useState(false);
	const hasRows = props.onShort !== null || props.onHardDay !== null;
	if (!hasRows && props.tasks.length === 0) return null;
	return (
		<View className="rounded-card bg-surface px-4">
			{props.onShort && (
				<LinkRow
					label="Je n’ai que 3 minutes"
					isFirst
					onPress={props.onShort}
				/>
			)}
			{props.onHardDay && (
				<LinkRow
					label="Journée difficile"
					isFirst={props.onShort === null}
					onPress={props.onHardDay}
				/>
			)}
			{props.tasks.length > 0 && (
				<LinkRow
					label="Faire autre chose"
					isFirst={!hasRows}
					isOpen={isOpen}
					onPress={() => setIsOpen(!isOpen)}
				/>
			)}
			{isOpen && <TaskRows {...props} isUnderHeader />}
		</View>
	);
}

/** « Fait aujourd’hui (3) », folded: each session opens, to check it or correct it */
export function DoneCard(props: {
	done: DoneItem[];
	onPress: (item: DoneItem) => void;
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const Icon = isOpen ? ChevronDown : ChevronRight;
	if (props.done.length === 0) return null;
	return (
		<View className="rounded-card bg-surface px-4">
			<Pressable
				onPress={() => setIsOpen(!isOpen)}
				accessibilityRole="button"
				accessibilityState={{ expanded: isOpen }}
				className="min-h-14 flex-row items-center gap-3 py-3 active:opacity-70"
			>
				<Check size={18} color={colors.brand} strokeWidth={2.5} />
				<Text maxFontSizeMultiplier={2} className="flex-1 text-base">
					Fait aujourd’hui ({props.done.length})
				</Text>
				<Icon size={16} color={colors.mutedForeground} />
			</Pressable>
			{isOpen &&
				props.done.map((item) => (
					<Pressable
						key={item.kind === "session" ? item.sessionId : item.moment}
						onPress={() => props.onPress(item)}
						accessibilityRole="button"
						accessibilityHint="Ouvre pour vérifier ou corriger"
						className="min-h-11 flex-row items-center gap-3 border-t border-border py-3 active:opacity-70"
					>
						<Text maxFontSizeMultiplier={2} className="flex-1 text-sm">
							{item.kind === "session" ? item.name : JOURNAL_TITLE[item.moment]}
						</Text>
						{item.kind === "session" && (
							<Text maxFontSizeMultiplier={2} className="text-sm text-muted">
								{clockText(new Date(item.at))}
							</Text>
						)}
						<ChevronRight size={16} color={colors.mutedForeground} />
					</Pressable>
				))}
		</View>
	);
}
