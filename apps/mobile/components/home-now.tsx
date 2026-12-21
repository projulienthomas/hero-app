import { Check, ChevronDown, ChevronRight, Clock } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";

import { SectionLabel } from "@/components/home-section";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { aboutText, journalMinutes } from "@/lib/dashboard/duration";
import { clockText, type DueItem } from "@/lib/pathway/cadence";
import {
	availableText,
	journalText,
	occurrenceText,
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
	/** How many exercises a program day has */
	exercisesOf: (dayId: string) => number;
};

export const taskKey = (task: HomeTask) =>
	task.kind === "day"
		? task.item.dayId
		: task.kind === "next"
			? task.day.id
			: task.kind;

const isWaiting = (task: HomeTask) =>
	task.kind === "day" && task.item.status === "waiting";

function titleOf(task: HomeTask): string {
	if (task.kind === "day") return task.item.name;
	if (task.kind === "next") return task.day.name;
	return task.kind === "resume" ? task.name : "Ton journal";
}

/** The sentence under a task's name: its program when needed, which one it is, how long it takes */
function detailOf(
	task: HomeTask,
	context: TaskContext,
	withExercises: boolean,
): string {
	if (task.kind === "resume") {
		return `Commencée à ${clockText(new Date(task.startedAt))}`;
	}
	if (task.kind === "journal") {
		const left = task.journal.total - task.journal.filled;
		return `${journalText(task.journal)} · ${aboutText(journalMinutes(left))}`;
	}
	const day =
		task.kind === "day"
			? { id: task.item.dayId, program: task.item.programName }
			: { id: task.day.id, program: task.day.programName };
	const minutes = context.minutesOf(day.id);
	const exercises = context.exercisesOf(day.id);
	const isLater = task.kind === "day" && isWaiting(task);
	return [
		context.shared.has(titleOf(task)) ? day.program : null,
		isLater && task.item.availableAt !== null
			? `À partir de ${availableText(task.item.availableAt, context.now).replace(/^à /, "")}`
			: null,
		task.kind === "day" ? occurrenceText(task.item) : null,
		withExercises && exercises > 0
			? `${exercises} exercice${exercises > 1 ? "s" : ""}`
			: null,
		minutes !== null && !isLater ? aboutText(minutes) : null,
	]
		.filter(Boolean)
		.join(" · ");
}

function Card(props: { children: ViewProps["children"] }) {
	return (
		<View className="gap-5 rounded-card bg-surface p-5">{props.children}</View>
	);
}

// « Maintenant »: the one thing to do, and the only filled button of the screen
export function NowCard(props: {
	task: HomeTask;
	context: TaskContext;
	isPending: boolean;
	onPress: () => void;
}) {
	const task = props.task;
	const title = titleOf(task);
	const detail = detailOf(task, props.context, true);
	const label =
		task.kind === "resume"
			? "Reprendre"
			: task.kind === "journal"
				? "Noter ma journée"
				: "Commencer";
	return (
		<Card>
			<View className="gap-1">
				<Text className="text-sm font-medium text-accent">
					{task.kind === "resume" ? "Séance en cours" : "Maintenant"}
				</Text>
				<Text
					className="text-xl font-semibold"
					numberOfLines={3}
					accessibilityRole="header"
				>
					{title}
				</Text>
				{detail ? <Text className="text-base text-muted">{detail}</Text> : null}
			</View>
			<Button
				onPress={props.onPress}
				isPending={props.isPending}
				accessibilityLabel={
					task.kind === "journal" ? label : `${label} ${title}`
				}
			>
				<Button.Label>{label}</Button.Label>
			</Button>
		</Card>
	);
}

// Nothing to do now: the day is over, a session waits for its hour, or nothing is expected
export function CalmCard(props: {
	state: "complete" | "waiting" | "free";
	/** The session that waits, when one does */
	next: DueItem | null;
	now: Date;
}) {
	const colors = useThemeColors();
	const isComplete = props.state === "complete";
	const Icon = isComplete ? Check : Clock;
	const title = isComplete
		? "C’est fini pour aujourd’hui"
		: props.state === "waiting"
			? "Rien à faire pour l’instant"
			: "Rien de prévu aujourd’hui";
	return (
		<View
			className="flex-row items-center gap-4 rounded-card bg-surface p-5"
			accessible
		>
			{props.state !== "free" && (
				<View
					className={cn(
						"h-10 w-10 items-center justify-center rounded-full",
						isComplete ? "bg-accent-soft" : "bg-default",
					)}
				>
					<Icon
						size={20}
						color={isComplete ? colors.brand : colors.mutedForeground}
						strokeWidth={2.25}
					/>
				</View>
			)}
			<View className="flex-1 gap-0.5">
				<Text className="text-xl font-semibold">{title}</Text>
				{props.next && props.next.availableAt !== null ? (
					<Text className="text-base text-muted">
						{props.next.name} {availableText(props.next.availableAt, props.now)}
					</Text>
				) : null}
			</View>
		</View>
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
	const detail = detailOf(props.task, props.context, false);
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
					className={cn("text-base font-medium", waiting && "text-muted")}
					numberOfLines={2}
				>
					{title}
				</Text>
				{detail ? <Text className="text-sm text-muted">{detail}</Text> : null}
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

/** « Ensuite aujourd’hui »: what is left of the day, a tap opens it. Hidden when nothing is. */
export function LaterList(props: TaskListProps) {
	if (props.tasks.length === 0) return null;
	return (
		<View className="gap-2">
			<SectionLabel label="Ensuite aujourd’hui" />
			<View className="rounded-card bg-surface px-4">
				<TaskRows {...props} />
			</View>
		</View>
	);
}

/** « Faire une autre séance »: what is possible without being expected today, folded */
export function OtherList(props: TaskListProps) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const Icon = isOpen ? ChevronDown : ChevronRight;
	if (props.tasks.length === 0) return null;
	return (
		<View className="rounded-card bg-surface px-4">
			<Pressable
				onPress={() => setIsOpen(!isOpen)}
				accessibilityRole="button"
				accessibilityState={{ expanded: isOpen }}
				className="min-h-14 flex-row items-center gap-3 py-3 active:opacity-70"
			>
				<Text className="flex-1 text-base">Faire autre chose</Text>
				<Icon size={16} color={colors.mutedForeground} />
			</Pressable>
			{isOpen && <TaskRows {...props} isUnderHeader />}
		</View>
	);
}

/** « Fait aujourd’hui : Routine A, Journal » */
export function DoneLine(props: { done: string[] }) {
	const colors = useThemeColors();
	if (props.done.length === 0) return null;
	return (
		<View className="flex-row gap-2 px-1" accessible>
			<View className="pt-0.5">
				<Check size={16} color={colors.mutedForeground} strokeWidth={2.5} />
			</View>
			<Text className="flex-1 text-sm text-muted">
				Fait aujourd’hui : {props.done.join(", ")}
			</Text>
		</View>
	);
}
