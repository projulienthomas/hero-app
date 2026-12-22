import {
	ChevronDown,
	ChevronUp,
	Clock,
	Dumbbell,
	Moon,
	NotebookPen,
	Play,
	Sunrise,
	type LucideIcon,
} from "lucide-react-native";
import { useEffect, useId, useState } from "react";
import {
	AccessibilityInfo,
	Platform,
	Pressable,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import Svg, {
	Circle,
	Defs,
	Path,
	RadialGradient,
	Stop,
} from "react-native-svg";

import { GlassCard } from "@/components/dashboard/surfaces";
import {
	detailOf,
	isWaiting,
	taskKey,
	titleOf,
	type TaskContext,
} from "@/components/home-now";
import { SectionLabel } from "@/components/home-section";
import { Text } from "@/components/ui/text";
import { aboutText, journalMinutes } from "@/lib/dashboard/duration";
import { clockText } from "@/lib/pathway/cadence";
import {
	availableText,
	EVENING_START_HOUR,
	journalText,
	occurrenceText,
	type HomeTask,
} from "@/lib/pathway/home";
import { useThemeColors, type ThemeColors } from "@/lib/theme";
import { useColorScheme } from "@/lib/useColorScheme";
import { cn } from "@/lib/utils";

// What is left of the day as small tiles: a name, how long it takes (or when it opens), and a fine
// pattern that tells a session from the journal at a glance. Color and pattern never carry a meaning
// alone: the words say everything.

const GAP = 8;
const PADDING = 12;
/** Under this width, at the default text size, a tile is too narrow for its words */
const MIN_TILE_WIDTH = 96;
const MAX_COLUMNS = 3;
/** The average width of a character of a tile's title (14 pt Inter Medium) */
const TITLE_CHAR_WIDTH = 7.4;
const TITLE_LINES = 2;
/** The same for its figure (18 pt Inter SemiBold), kept on one line */
const VALUE_CHAR_WIDTH = 9.4;
/** The same in the main card, where the figure is smaller (16 pt) and shares its line with the icon */
const COMPACT_VALUE_CHAR_WIDTH = 8.4;
const COMPACT_ICON_SIZE = 26;
const COMPACT_ICON_GAP = 4;

// Translucent fills no token covers: a tile lets the gradient or the glass under it show through
const FILLS = {
	light: {
		embedded: "rgba(255, 255, 255, 0.5)",
		glass: "rgba(96, 108, 168, 0.09)",
		edge: "rgba(255, 255, 255, 0.7)",
		halo: "rgba(255, 255, 255, 0.65)",
	},
	dark: {
		embedded: "rgba(12, 16, 34, 0.55)",
		glass: "rgba(190, 202, 255, 0.08)",
		edge: "rgba(255, 255, 255, 0.14)",
		halo: "rgba(12, 16, 34, 0.65)",
	},
} as const;

/** `halo`: behind a compact tile's icon, so that it stands out from the pattern */
type Glass = { fill: string; edge: string; halo: string };

type Pattern = "hatch" | "waves" | "crosses" | "dots" | "rings";

type Look = {
	icon: LucideIcon;
	pattern: Pattern;
	color: keyof ThemeColors;
};

/** The sessions of a day take turns, so that two tiles side by side do not look the same */
const SESSION_LOOKS: Pick<Look, "pattern" | "color">[] = [
	{ pattern: "hatch", color: "chart4" },
	{ pattern: "waves", color: "chart1" },
	{ pattern: "crosses", color: "chart3" },
];

/** `rank`: how many sessions come before this one in the list */
function lookOf(task: HomeTask, rank: number): Look {
	if (task.kind === "journal") {
		return task.journal.moment === "evening"
			? { icon: Moon, pattern: "rings", color: "chart2" }
			: {
					icon: task.journal.moment === "morning" ? Sunrise : NotebookPen,
					pattern: "dots",
					color: "chart5",
				};
	}
	return {
		icon: task.kind === "resume" ? Play : isWaiting(task) ? Clock : Dumbbell,
		...SESSION_LOOKS[rank % SESSION_LOOKS.length],
	};
}

const dayIdOf = (task: HomeTask) =>
	task.kind === "day"
		? task.item.dayId
		: task.kind === "next"
			? task.day.id
			: null;

/** "≈ 6 min": « Environ 6 min », short enough for a tile */
const shortAbout = (minutes: number) =>
	aboutText(minutes).replace("Environ ", "≈\u00a0");

type TileText = {
	/** The one figure of the tile: how long, or from when; null while unknown */
	value: string | null;
	/** What tells it apart: its program, which one of the day it is, what it holds */
	note: string;
	/** The part of the note a folded row cannot do without; the rest waits for the whole day */
	brief: string;
	accessibilityLabel: string;
};

function tileText(
	task: HomeTask,
	context: TaskContext,
	exercises: string[],
	isWide: boolean,
): TileText {
	const title = titleOf(task);
	const spoken = [title, detailOf(task, context)];

	if (task.kind === "resume") {
		return {
			value: "En cours",
			note: `Commencée à ${clockText(new Date(task.startedAt))}`,
			brief: "",
			accessibilityLabel: spoken.join(", "),
		};
	}
	if (task.kind === "journal") {
		const isTonight =
			task.journal.moment === "evening" &&
			context.now.getHours() < EVENING_START_HOUR;
		return {
			value: isTonight
				? "Ce soir"
				: shortAbout(journalMinutes(task.journal.total - task.journal.filled)),
			note: journalText(task.journal),
			brief: isTonight ? journalText(task.journal) : "",
			accessibilityLabel: spoken.join(", "),
		};
	}

	const minutes = context.minutesOf(
		task.kind === "day" ? task.item.dayId : task.day.id,
	);
	const availableAt =
		task.kind === "day" && isWaiting(task) ? task.item.availableAt : null;
	const program =
		task.kind === "day" ? task.item.programName : task.day.programName;
	// The hour takes the place of the duration, which then goes with the rest
	const waitingMinutes =
		availableAt !== null && minutes !== null ? aboutText(minutes) : null;
	const count =
		exercises.length > 0
			? `${exercises.length}\u00a0exercice${exercises.length > 1 ? "s" : ""}`
			: null;
	const sharedProgram = context.shared.has(title) ? program : null;
	const facts = [
		sharedProgram,
		task.kind === "day" ? occurrenceText(task.item) : null,
		waitingMinutes,
	];
	return {
		value:
			availableAt !== null
				? `Dès ${availableText(availableAt, context.now).replace(/^à /, "")}`
				: minutes !== null
					? shortAbout(minutes)
					: null,
		// A narrow tile has no room for both: what tells it apart comes before what it holds
		note:
			(isWide ? [...facts, exercises.join(", ")] : facts)
				.filter(Boolean)
				.join(" · ") ||
			(count ?? ""),
		brief: [sharedProgram, waitingMinutes].filter(Boolean).join(" · "),
		accessibilityLabel: [...spoken, waitingMinutes, count]
			.filter(Boolean)
			.join(", "),
	};
}

/** How many lines a title takes, cut between words; Infinity when a word alone is too long */
function lineCount(title: string, charsPerLine: number): number {
	let lines = 1;
	let used = 0;
	for (const word of title.trim().split(/\s+/)) {
		if (word.length > charsPerLine) return Infinity;
		if (used > 0 && used + 1 + word.length > charsPerLine) {
			lines += 1;
			used = word.length;
		} else {
			used += (used > 0 ? 1 : 0) + word.length;
		}
	}
	return lines;
}

/** The most tiles side by side, up to three, that leave every name and every figure whole */
function columnCount(
	tiles: { title: string; value: string | null }[],
	width: number,
	fontScale: number,
	isCompact: boolean,
): number {
	for (
		let columns = Math.min(MAX_COLUMNS, tiles.length);
		columns > 1;
		columns -= 1
	) {
		const tile = (width - GAP * (columns - 1)) / columns;
		const room = (tile - 2 * PADDING) / fontScale;
		const valueRoom = isCompact
			? (tile - 2 * PADDING - COMPACT_ICON_SIZE - COMPACT_ICON_GAP) / fontScale
			: room;
		const valueCharWidth = isCompact
			? COMPACT_VALUE_CHAR_WIDTH
			: VALUE_CHAR_WIDTH;
		const charsPerLine = Math.floor(room / TITLE_CHAR_WIDTH);
		if (
			tile >= MIN_TILE_WIDTH * fontScale &&
			tiles.every(
				({ title, value }) =>
					lineCount(title, charsPerLine) <= TITLE_LINES &&
					(value?.length ?? 0) * valueCharWidth <= valueRoom,
			)
		) {
			return columns;
		}
	}
	return 1;
}

/** Rows as even as possible, the longest first: 4 in rows of three make 2 + 2, not 3 + 1 */
function inRows<T>(items: T[], columns: number): T[][] {
	const count = Math.ceil(items.length / columns);
	const base = Math.floor(items.length / count);
	const longer = items.length % count;
	const rows: T[][] = [];
	let start = 0;
	for (let index = 0; index < count; index += 1) {
		const end = start + base + (index < longer ? 1 : 0);
		rows.push(items.slice(start, end));
		start = end;
	}
	return rows;
}

/** Full rows, whatever is left on the last: unfolding never moves a tile of the first row */
const inFullRows = <T,>(items: T[], columns: number): T[][] =>
	Array.from({ length: Math.ceil(items.length / columns) }, (_, index) =>
		items.slice(index * columns, (index + 1) * columns),
	);

/** « Réduire la transparence » or « Augmenter le contraste »: solid tiles, without a pattern */
function useSolidTiles() {
	const [isOpaque, setIsOpaque] = useState(false);
	const [isHighContrast, setIsHighContrast] = useState(false);
	useEffect(() => {
		if (Platform.OS !== "ios") return;
		AccessibilityInfo.isReduceTransparencyEnabled().then(setIsOpaque);
		AccessibilityInfo.isDarkerSystemColorsEnabled().then(setIsHighContrast);
		const subscriptions = [
			AccessibilityInfo.addEventListener(
				"reduceTransparencyChanged",
				setIsOpaque,
			),
			AccessibilityInfo.addEventListener(
				"darkerSystemColorsChanged",
				setIsHighContrast,
			),
		];
		return () => subscriptions.forEach((item) => item.remove());
	}, []);
	return isOpaque || isHighContrast;
}

const PATTERN_WIDTH = 96;
const PATTERN_HEIGHT = 80;
const COMPACT_PATTERN_SCALE = 0.75;

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

function PatternMarks(props: { pattern: Pattern; paint: string }) {
	if (props.pattern === "dots") {
		// Bigger towards the corner
		return range(9).flatMap((column) =>
			range(8).map((row) => (
				<Circle
					key={`${column}:${row}`}
					cx={6 + column * 10.5}
					cy={5 + row * 10}
					r={0.7 + column * 0.14}
					fill={props.paint}
				/>
			)),
		);
	}
	if (props.pattern === "rings") {
		return range(9).map((index) => (
			<Circle
				key={index}
				cx={PATTERN_WIDTH - 10}
				cy={14}
				r={14 + index * 9}
				stroke={props.paint}
				strokeWidth={1}
				fill="none"
			/>
		));
	}
	const path = {
		hatch: range(16)
			.map((index) => `M${index * 11} -2l-84 84`)
			.join(""),
		waves: range(8)
			.map((index) => `M0 ${5 + index * 11}q12 -9 24 0t24 0t24 0t24 0`)
			.join(""),
		crosses: range(7)
			.flatMap((column) =>
				range(6).map(
					(row) => `M${5 + column * 14} ${8 + row * 14}h5m-2.5 -2.5v5`,
				),
			)
			.join(""),
	}[props.pattern];
	return <Path d={path} stroke={props.paint} strokeWidth={1} fill="none" />;
}

/**
 * In the top right corner, faded out before it reaches the words. In a compact tile, whose name starts at
 * the top, smaller and in the bottom right corner, behind the icon.
 */
function TilePattern(props: {
	pattern: Pattern;
	color: string;
	isCompact: boolean;
}) {
	const scale = props.isCompact ? COMPACT_PATTERN_SCALE : 1;
	// The gradient's name is shared by the whole page on the web
	const id = `tile-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
	return (
		<View
			style={props.isCompact ? styles.compactPattern : styles.pattern}
			pointerEvents="none"
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			<Svg
				width={PATTERN_WIDTH * scale}
				height={PATTERN_HEIGHT * scale}
				viewBox={`0 0 ${PATTERN_WIDTH} ${PATTERN_HEIGHT}`}
			>
				<Defs>
					<RadialGradient
						id={id}
						gradientUnits="userSpaceOnUse"
						cx={PATTERN_WIDTH}
						cy={0}
						r={PATTERN_WIDTH}
					>
						<Stop offset={0} stopColor={props.color} stopOpacity={0.7} />
						<Stop offset={0.4} stopColor={props.color} stopOpacity={0.45} />
						<Stop offset={0.85} stopColor={props.color} stopOpacity={0} />
					</RadialGradient>
				</Defs>
				<PatternMarks pattern={props.pattern} paint={`url(#${id})`} />
			</Svg>
		</View>
	);
}

function DayTile(props: {
	task: HomeTask;
	look: Look;
	context: TaskContext;
	exercises: string[];
	/** Alone on its row: its icon goes beside the words, and its exercises are named */
	isWide: boolean;
	/** In the main card: the name on top, then the figure and a small icon on one line */
	isCompact: boolean;
	/** Only the figure and what cannot wait: the row is folded */
	isBrief: boolean;
	isDisabled: boolean;
	/** null: solid, without a pattern */
	glass: Glass | null;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const text = tileText(
		props.task,
		props.context,
		props.exercises,
		props.isWide,
	);
	const waiting = isWaiting(props.task);
	const Icon = props.look.icon;
	const icon = (
		<Icon
			size={props.isCompact ? 16 : 18}
			color={colors[props.look.color]}
			strokeWidth={2}
		/>
	);
	// Without a figure, the note is all there is to say
	const note = props.isBrief && text.value ? text.brief : text.note;
	return (
		<Pressable
			onPress={props.onPress}
			disabled={waiting || props.isDisabled}
			accessible
			accessibilityRole={waiting ? undefined : "button"}
			accessibilityLabel={text.accessibilityLabel}
			className={cn(
				!waiting && "active:opacity-70",
				!props.glass && "border-muted bg-default",
			)}
			style={[
				styles.tile,
				props.isCompact && styles.compactTile,
				props.glass && {
					backgroundColor: props.glass.fill,
					borderColor: props.glass.edge,
				},
			]}
		>
			{props.glass && (
				<TilePattern
					pattern={props.look.pattern}
					color={colors[props.look.color]}
					isCompact={props.isCompact}
				/>
			)}
			{props.isCompact ? (
				<>
					<View>
						<Text
							className="text-sm font-medium"
							style={styles.compactTitle}
							numberOfLines={props.isWide ? 3 : TITLE_LINES}
						>
							{titleOf(props.task)}
						</Text>
						{note ? (
							<Text className="text-xs" numberOfLines={3}>
								{note}
							</Text>
						) : null}
					</View>
					<View style={styles.compactFoot}>
						<Text
							className="text-base font-semibold"
							style={[styles.value, styles.compactValue]}
							numberOfLines={2}
						>
							{text.value}
						</Text>
						<View
							style={[
								styles.compactIcon,
								props.glass && { backgroundColor: props.glass.halo },
							]}
						>
							{icon}
						</View>
					</View>
				</>
			) : (
				<>
					{!props.isWide && icon}
					<View style={props.isWide ? styles.wide : styles.narrow}>
						<View style={props.isWide ? styles.wideWords : undefined}>
							<Text
								className="text-sm font-medium"
								numberOfLines={props.isWide ? 3 : TITLE_LINES}
							>
								{titleOf(props.task)}
							</Text>
							{text.value ? (
								<Text
									className="text-lg font-semibold"
									style={styles.value}
									numberOfLines={2}
								>
									{text.value}
								</Text>
							) : null}
							{note ? (
								<Text className="text-xs" numberOfLines={3}>
									{note}
								</Text>
							) : null}
						</View>
						{props.isWide && icon}
					</View>
				</>
			)}
		</Pressable>
	);
}

/** « +3 autres », then « Replier »: beside the label, it costs the main card no height of its own */
function FoldButton(props: {
	isOpen: boolean;
	hidden: number;
	total: number;
	glass: Glass | null;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.isOpen ? ChevronUp : ChevronDown;
	const more = `+${props.hidden}\u00a0autre${props.hidden > 1 ? "s" : ""}`;
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityState={{ expanded: props.isOpen }}
			accessibilityLabel={
				props.isOpen
					? "Replier les activités"
					: `${more}, voir les ${props.total} activités`
			}
			className="active:opacity-70"
			style={styles.fold}
		>
			<View
				className={cn(!props.glass && "border-muted bg-default")}
				style={[
					styles.foldPill,
					props.glass && {
						backgroundColor: props.glass.fill,
						borderColor: props.glass.edge,
					},
				]}
			>
				<Text className="text-sm font-semibold" style={styles.value}>
					{props.isOpen ? "Replier" : more}
				</Text>
				<Icon size={16} color={colors.foreground} strokeWidth={2.25} />
			</View>
		</Pressable>
	);
}

/**
 * What is left of the day, a tap opens it. Hidden when nothing is. `embedded`: inside the main card,
 * under its action, straight on the gradient, folded to one row so that the rest of the page shows;
 * otherwise whole, in a glass card of its own.
 */
export function LaterList(props: {
	label: string;
	tasks: HomeTask[];
	context: TaskContext;
	isDisabled: boolean;
	onPress: (task: HomeTask) => void;
	embedded?: boolean;
	/** The names of a program day's exercises; none while unknown */
	exercisesOf?: (dayId: string) => string[];
}) {
	const window = useWindowDimensions();
	const { isDarkColorScheme } = useColorScheme();
	const isSolid = useSolidTiles();
	const [measured, setMeasured] = useState<number | null>(null);
	const [isOpen, setIsOpen] = useState(false);

	if (props.tasks.length === 0) return null;

	const isCompact = props.embedded === true;
	const scheme = isDarkColorScheme ? "dark" : "light";
	const glass = isSolid
		? null
		: {
				fill: FILLS[scheme][isCompact ? "embedded" : "glass"],
				edge: FILLS[scheme].edge,
				halo: FILLS[scheme].halo,
			};
	// Before the first layout, the margins of the screen and of the card around the tiles
	const width = measured ?? window.width - 56;
	const columns = columnCount(
		props.tasks.map((task) => ({
			title: titleOf(task),
			value: tileText(task, props.context, [], false).value,
		})),
		width,
		window.fontScale,
		isCompact,
	);
	const tiles = props.tasks.map((task, index) => ({
		task,
		look: lookOf(
			task,
			props.tasks.slice(0, index).filter((other) => other.kind !== "journal")
				.length,
		),
	}));

	const hidden = isCompact ? Math.max(0, tiles.length - columns) : 0;
	const isFolded = hidden > 0 && !isOpen;
	const rows = isCompact
		? inFullRows(isFolded ? tiles.slice(0, columns) : tiles, columns)
		: inRows(tiles, columns);

	const grid = (
		<View
			style={styles.grid}
			onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}
		>
			{rows.map((row) => (
				<View key={taskKey(row[0].task)} style={styles.row}>
					{row.map(({ task, look }) => {
						const dayId = dayIdOf(task);
						return (
							<DayTile
								key={taskKey(task)}
								task={task}
								look={look}
								context={props.context}
								exercises={
									dayId === null ? [] : (props.exercisesOf?.(dayId) ?? [])
								}
								isWide={row.length === 1}
								isCompact={isCompact}
								isBrief={isFolded}
								isDisabled={props.isDisabled}
								glass={glass}
								onPress={() => props.onPress(task)}
							/>
						);
					})}
				</View>
			))}
		</View>
	);

	if (isCompact) {
		return (
			<View className="gap-2">
				<View style={styles.header}>
					{/* SectionLabel is muted, too pale on the gradient */}
					<Text
						className="shrink pl-2 text-xs font-semibold uppercase tracking-[1.2px]"
						accessibilityRole="header"
					>
						{props.label}
					</Text>
					{hidden > 0 && (
						<FoldButton
							isOpen={isOpen}
							hidden={hidden}
							total={tiles.length}
							glass={glass}
							onPress={() => setIsOpen(!isOpen)}
						/>
					)}
				</View>
				{grid}
			</View>
		);
	}
	return (
		<View className="gap-2">
			<SectionLabel label={props.label} />
			<GlassCard style={styles.card}>{grid}</GlassCard>
		</View>
	);
}

const styles = StyleSheet.create({
	card: { padding: 12 },
	grid: { gap: GAP },
	row: { flexDirection: "row", gap: GAP },
	tile: {
		flex: 1,
		minHeight: 64,
		gap: 8,
		padding: PADDING,
		borderRadius: 20,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	compactTile: { gap: 2, paddingVertical: 10, justifyContent: "space-between" },
	compactTitle: { lineHeight: 18 },
	compactFoot: {
		flexDirection: "row",
		alignItems: "center",
		gap: COMPACT_ICON_GAP,
	},
	compactValue: { flex: 1 },
	compactIcon: {
		width: COMPACT_ICON_SIZE,
		height: COMPACT_ICON_SIZE,
		borderRadius: COMPACT_ICON_SIZE / 2,
		alignItems: "center",
		justifyContent: "center",
	},
	compactPattern: {
		position: "absolute",
		bottom: 0,
		right: 0,
		transform: [{ scaleY: -1 }],
	},
	header: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		columnGap: 8,
	},
	// 44 pt to the touch, 32 in the layout: the margins reach into the space around the row
	fold: { minHeight: 44, marginVertical: -6, justifyContent: "center" },
	foldPill: {
		minHeight: 32,
		flexDirection: "row",
		alignItems: "center",
		gap: 4,
		paddingLeft: 12,
		paddingRight: 8,
		borderRadius: 16,
		borderCurve: "continuous",
		borderWidth: StyleSheet.hairlineWidth,
	},
	pattern: { position: "absolute", top: 0, right: 0 },
	narrow: { flexGrow: 1, justifyContent: "flex-end" },
	wide: { flexGrow: 1, flexDirection: "row", alignItems: "center", gap: 12 },
	wideWords: { flex: 1 },
	value: { fontVariant: ["tabular-nums"] },
});
