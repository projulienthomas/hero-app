import { Check, Clock, Pause, Sun } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import {
	AccessibilityInfo,
	Platform,
	useWindowDimensions,
	View,
	type ViewProps,
} from "react-native";
import Svg, { Circle, Line } from "react-native-svg";
import { ScopedVariables, useCSSVariable } from "uniwind";

import { HeroSurface } from "./surfaces";
import type { TaskContext } from "@/components/home-now";
import { RoutineDone } from "@/components/routine-done";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { aboutText, journalMinutes } from "@/lib/dashboard/duration";
import { noOrphan } from "@/lib/no-orphan";
import { clockText } from "@/lib/pathway/cadence";
import {
	availableText,
	EVENING_START_HOUR,
	JOURNAL_TITLE,
	occurrenceText,
	type HomeTask,
} from "@/lib/pathway/home";
import { useThemeColors } from "@/lib/theme";
import { useColorScheme } from "@/lib/useColorScheme";
import { cn } from "@/lib/utils";

// The dominant card of « Aujourd’hui »: the one thing to do now, or that nothing is. What is written
// straight on the gradient takes the foreground, never muted nor accent, which are not readable there; the
// action sits on it too, in colors set for it (OnGradient).

// The React types React Native is built with
type Node = ViewProps["children"];

type Pattern = "lines" | "dots" | "rings";

// What a task says -------------------------------------------------------------------------------

type HeroText = {
	eyebrow: string;
	title: string;
	/** The time it takes, or when it can be done: the pill */
	time: string | null;
	/** Which one it is, its program when two tasks share a name */
	detail: string | null;
	/** What is already done of it, drawn under the detail that says it in words */
	progress: { done: number; total: number } | null;
	action: string;
	pattern: Pattern;
};

const joined = (parts: (string | null)[]) =>
	parts.filter(Boolean).join(" · ") || null;

function heroText(task: HomeTask, context: TaskContext): HeroText {
	if (task.kind === "resume") {
		return {
			eyebrow: "Séance en cours",
			title: task.name,
			time: null,
			detail: `Commencée à ${clockText(new Date(task.startedAt))}`,
			progress: null,
			action: "Reprendre",
			pattern: "lines",
		};
	}
	if (task.kind === "journal") {
		const { moment, filled, total } = task.journal;
		const isTonight =
			moment === "evening" && context.now.getHours() < EVENING_START_HOUR;
		const duration = aboutText(journalMinutes(total - filled));
		// Before the first answer the duration says enough: the number of questions only comes with
		// what is already answered
		const answered =
			filled > 0
				? `${filled} réponse${filled > 1 ? "s" : ""} sur ${total}`
				: null;
		return {
			eyebrow: "Maintenant",
			title: JOURNAL_TITLE[moment],
			time: isTonight ? "Ce soir" : duration,
			detail: answered ?? (isTonight ? duration : null),
			progress: filled > 0 ? { done: filled, total } : null,
			action: filled > 0 ? "Continuer" : "Noter maintenant",
			pattern: "dots",
		};
	}
	const day =
		task.kind === "day"
			? {
					id: task.item.dayId,
					name: task.item.name,
					program: task.item.programName,
				}
			: { id: task.day.id, name: task.day.name, program: task.day.programName };
	const minutes = context.minutesOf(day.id);
	const program = context.shared.has(day.name) ? day.program : null;
	const base = {
		eyebrow: "Maintenant",
		// "Routine bureau · phase 1": the number never stands alone on the last line
		title: day.name.replace(/ (\d+)$/, "\u00a0$1"),
		time: minutes !== null ? aboutText(minutes) : null,
		action: "Commencer",
		pattern: "lines",
	} as const;
	if (task.kind === "next") return { ...base, detail: program, progress: null };

	const item = task.item;
	const occurrence = occurrenceText(item);
	const isDaily = item.cadence === "per_day";
	const total = isDaily ? item.count : (item.targetWeek ?? item.count);
	return {
		...base,
		time:
			item.status === "waiting" && item.availableAt !== null
				? `À partir de ${availableText(item.availableAt, context.now).replace(/^à /, "")}`
				: base.time,
		detail: joined([occurrence, program]),
		progress:
			occurrence !== null && total > 1
				? { done: isDaily ? item.doneToday : item.doneWeek, total }
				: null,
	};
}

// The pieces of the card ---------------------------------------------------------------------------

/** « Réduire la transparence », or more contrast: the pill turns opaque, the pattern goes */
function useIsPlain() {
	const [isOpaque, setIsOpaque] = useState(false);
	const [isHighContrast, setIsHighContrast] = useState(false);
	useEffect(() => {
		const isIos = Platform.OS === "ios";
		if (!isIos && Platform.OS !== "android") return;
		const subscriptions = [
			AccessibilityInfo.addEventListener(
				isIos ? "darkerSystemColorsChanged" : "highTextContrastChanged",
				setIsHighContrast,
			),
		];
		if (isIos) {
			subscriptions.push(
				AccessibilityInfo.addEventListener(
					"reduceTransparencyChanged",
					setIsOpaque,
				),
			);
			AccessibilityInfo.isReduceTransparencyEnabled().then(setIsOpaque);
			AccessibilityInfo.isDarkerSystemColorsEnabled().then(setIsHighContrast);
		} else {
			AccessibilityInfo.isHighTextContrastEnabled().then(setIsHighContrast);
		}
		return () => subscriptions.forEach((item) => item.remove());
	}, []);
	return isOpaque || isHighContrast;
}

const PATTERN_SIZE = 168;
/** The strongest a mark gets, at the card's corner: it never competes with the text over it */
const PATTERN_OPACITY = 0.16;

/**
 * A fine pattern in the top right corner, fading towards the text: lines for a session, dots for the
 * journal, rings when nothing is to be done.
 */
function CornerPattern(props: { pattern: Pattern }) {
	const color = useThemeColors().foreground;
	const size = PATTERN_SIZE;
	/** From the corner (0) to the edge of the pattern (1) */
	const opacityAt = (distance: number) =>
		PATTERN_OPACITY * Math.max(0, 1 - distance);

	let marks: Node;
	if (props.pattern === "rings") {
		marks = Array.from({ length: 9 }, (_, index) => {
			const radius = 24 + index * 16;
			return (
				<Circle
					key={index}
					cx={size}
					cy={0}
					r={radius}
					stroke={color}
					strokeWidth={1}
					strokeOpacity={opacityAt(radius / size)}
					fill="none"
				/>
			);
		});
	} else if (props.pattern === "lines") {
		marks = Array.from({ length: 13 }, (_, index) => {
			const reach = 12 + index * 12;
			return (
				<Line
					key={index}
					x1={size - reach}
					y1={0}
					x2={size}
					y2={reach}
					stroke={color}
					strokeWidth={1}
					strokeOpacity={opacityAt(reach / size)}
				/>
			);
		});
	} else {
		marks = Array.from({ length: 144 }, (_, index) => {
			const x = size - 8 - (index % 12) * 13;
			const y = 8 + Math.floor(index / 12) * 13;
			const opacity = opacityAt(Math.hypot(size - x, y) / size);
			return opacity === 0 ? null : (
				<Circle
					key={index}
					cx={x}
					cy={y}
					r={1.5}
					fill={color}
					fillOpacity={opacity * 1.5}
				/>
			);
		});
	}
	return (
		<View
			className="absolute right-0 top-0"
			pointerEvents="none"
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			<Svg width={size} height={size}>
				{marks}
			</Svg>
		</View>
	);
}

/** The gradient, its pattern, the content, then the day's tiles, all on the same edges */
function HeroCard(props: {
	pattern: Pattern;
	isPlain: boolean;
	tiles?: Node;
	children: Node;
}) {
	return (
		<HeroSurface>
			{!props.isPlain && <CornerPattern pattern={props.pattern} />}
			<View className="gap-4 px-4 pb-4 pt-5">{props.children}</View>
			{props.tiles ? <View className="px-4 pb-4">{props.tiles}</View> : null}
		</HeroSurface>
	);
}

function Eyebrow(props: { label: string; isLive?: boolean }) {
	return (
		<View className="shrink flex-row items-center gap-2">
			{props.isLive && <View className="h-2 w-2 rounded-full bg-foreground" />}
			<Text className="shrink text-xs font-semibold uppercase tracking-[1.2px]">
				{props.label}
			</Text>
		</View>
	);
}

/** « Environ 6 min », where a glance looks for it */
function TimePill(props: { text: string; isPlain: boolean }) {
	const colors = useThemeColors();
	return (
		<View
			className={cn(
				"shrink flex-row items-center gap-1.5 rounded-full px-3 py-1.5",
				props.isPlain ? "bg-surface" : "bg-surface/60",
			)}
		>
			<Clock size={14} color={colors.foreground} strokeWidth={2.25} />
			<Text className="shrink text-sm font-semibold tabular-nums">
				{props.text}
			</Text>
		</View>
	);
}

/** Above this many parts, one continuous bar reads better */
const MAX_SEGMENTS = 10;

/** What is done out of what is asked. The sentence over it says it: VoiceOver skips the drawing */
function Progress(props: { done: number; total: number }) {
	const done = Math.min(props.done, props.total);
	return (
		<View
			className="flex-row gap-1.5"
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			{props.total <= MAX_SEGMENTS ? (
				Array.from({ length: props.total }, (_, index) => (
					<View
						key={index}
						className={cn(
							"h-1.5 flex-1 rounded-full",
							index < done ? "bg-foreground" : "bg-foreground/20",
						)}
					/>
				))
			) : (
				<View className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/20">
					<View
						className="h-full rounded-full bg-foreground"
						style={{ width: `${(done / props.total) * 100}%` }}
					/>
				</View>
			)}
		</View>
	);
}

/**
 * The action, straight on the gradient. The buttons and RoutineDone are the app's own: only their colors
 * change here. Their gray text takes the foreground; in dark, where the accent fill sinks into the
 * indigo, the filled button is the light accent under dark text, and the soft one a lighter slate.
 */
function OnGradient(props: { children: Node }) {
	const { isDarkColorScheme } = useColorScheme();
	const { foreground, background, brand } = useThemeColors();
	const segment = String(useCSSVariable("--color-segment") ?? "");
	const variables = useMemo(
		() => ({
			"--muted": foreground,
			...(isDarkColorScheme && {
				"--accent": brand,
				"--accent-foreground": background,
				"--default": segment,
			}),
		}),
		[isDarkColorScheme, foreground, background, brand, segment],
	);
	return (
		<ScopedVariables variables={variables}>{props.children}</ScopedVariables>
	);
}

/** The title's size: smaller on a narrow phone or with large text, where it is also never cut */
function useTitleFit() {
	const { width, fontScale } = useWindowDimensions();
	const isLargeText = fontScale >= 1.4;
	return {
		className: cn(
			"font-semibold tracking-[-0.5px]",
			isLargeText || width < 360 ? "text-2xl" : "text-3xl",
		),
		numberOfLines: isLargeText ? undefined : 3,
	};
}

// The cards ----------------------------------------------------------------------------------------

// « Maintenant »: the one thing to do, and the only filled button of the screen. A routine the user knows
// is done away from the phone: one tap says so (components/routine-done.tsx), and its sheet stays a tap
// away for the gestures or to note something else.
export function NowCard(props: {
	task: HomeTask;
	context: TaskContext;
	isPending: boolean;
	onPress: () => void;
	/** The day's tiles, at the foot of the card */
	children?: ViewProps["children"];
}) {
	const isPlain = useIsPlain();
	const titleFit = useTitleFit();
	const task = props.task;
	const text = heroText(task, props.context);
	const dayId =
		task.kind === "day"
			? task.item.dayId
			: task.kind === "next"
				? task.day.id
				: null;

	return (
		<HeroCard pattern={text.pattern} isPlain={isPlain} tiles={props.children}>
			<View className="gap-2">
				{/* As high without its pill: the title does not move when the minutes arrive */}
				<View className="min-h-8 flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
					<Eyebrow label={text.eyebrow} isLive={task.kind === "resume"} />
					{text.time && <TimePill text={text.time} isPlain={isPlain} />}
				</View>
				<View className="gap-1">
					<Text
						className={titleFit.className}
						numberOfLines={titleFit.numberOfLines}
						accessibilityRole="header"
					>
						{text.title}
					</Text>
					{text.detail && (
						<Text className="text-base tabular-nums">{text.detail}</Text>
					)}
				</View>
				{text.progress && <Progress {...text.progress} />}
			</View>
			{dayId !== null ? (
				<OnGradient>
					<RoutineDone key={dayId} dayId={dayId} />
				</OnGradient>
			) : (
				<OnGradient>
					<Button
						onPress={props.onPress}
						isPending={props.isPending}
						accessibilityLabel={`${text.action} ${text.title}`}
					>
						<Button.Label>{text.action}</Button.Label>
					</Button>
				</OnGradient>
			)}
		</HeroCard>
	);
}

// Nothing to do now: the day is over, something waits for its hour, nothing is expected, or the user
// stopped there. Which one is read from the props: only a day stopped by the user has an action to take
// it up again, and only something that waits has a detail without one.
export function CalmCard(props: {
	title: string;
	detail?: string | null;
	isDone?: boolean;
	action?: { label: string; onPress: () => void };
	/** The day's tiles, at the foot of the card */
	children?: ViewProps["children"];
}) {
	const colors = useThemeColors();
	const isPlain = useIsPlain();
	const titleFit = useTitleFit();
	const Icon = props.isDone
		? Check
		: props.action
			? Pause
			: props.detail
				? Clock
				: Sun;
	return (
		<HeroCard pattern="rings" isPlain={isPlain} tiles={props.children}>
			<View className="gap-3" accessible accessibilityRole="header">
				<View
					className={cn(
						"h-10 w-10 items-center justify-center rounded-full",
						isPlain ? "bg-surface" : "bg-surface/90",
					)}
				>
					<Icon
						size={20}
						color={props.isDone ? colors.brand : colors.foreground}
						strokeWidth={props.isDone ? 2.75 : 2}
					/>
				</View>
				<View className="gap-1">
					<Text className={titleFit.className}>{noOrphan(props.title)}</Text>
					{props.detail ? (
						<Text className="text-base tabular-nums">{props.detail}</Text>
					) : null}
				</View>
			</View>
			{props.action && (
				<OnGradient>
					<Button variant="secondary" onPress={props.action.onPress}>
						<Button.Label>{props.action.label}</Button.Label>
					</Button>
				</OnGradient>
			)}
		</HeroCard>
	);
}
