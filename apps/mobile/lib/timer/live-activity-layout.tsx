// The Live Activity of a countdown (ADR-0008): Dynamic Island (compact, minimal, expanded) and the lock
// screen banner. The `'widget'` directive turns this function into source that runs in the widget
// extension, away from the app: it may only use Expo UI's SwiftUI components and modifiers, its props
// and the environment; no hooks, no imports at runtime, nothing declared outside the function. While it
// runs, the time is drawn by the system from `startedAt` and `endsAt`, so it ticks with the app
// suspended or killed; once past the end (`isStale`) or ended, it shows "terminé".
import {
	HStack,
	Image,
	ProgressView,
	Spacer,
	Text,
	VStack,
} from "@expo/ui/swift-ui";
import {
	font,
	foregroundStyle,
	frame,
	labelsHidden,
	lineLimit,
	monospacedDigit,
	multilineTextAlignment,
	padding,
	progressViewStyle,
	tint,
} from "@expo/ui/swift-ui/modifiers";
import type { LiveActivityEnvironment, LiveActivityLayout } from "expo-widgets";

import type { ActivityProps } from "./live-activity-content";

export function countdownActivityLayout(
	props: ActivityProps,
	environment: LiveActivityEnvironment,
): LiveActivityLayout {
	"widget";
	const isOver = props.state === "done" || environment.isStale === true;
	const isPaused = !isOver && props.state === "paused";
	const isRunning = !isOver && !isPaused;
	// The Dynamic Island is always black: the dark accent there, the scheme's on the lock screen
	const accent =
		environment.colorScheme === "dark" ? props.accentDark : props.accent;
	const islandAccent = props.accentDark;
	const interval = {
		lower: new Date(props.startedAt),
		upper: new Date(props.endsAt),
	};
	const title = isOver ? props.doneTitle : props.title;
	// Once over, the title already says it
	const status = isPaused ? "En pause" : "";
	const line = [status, props.detail].filter((part) => part !== "").join(" · ");
	const symbol = isOver
		? "checkmark.circle.fill"
		: isPaused
			? "pause.circle.fill"
			: "timer";
	const secondary = foregroundStyle({
		type: "hierarchical",
		style: "secondary",
	});

	// The time left: ticking while it runs, frozen while paused, 0:00 once over
	const digits = (size: number, color: string, width?: number) => {
		const modifiers = [
			font({ size, weight: "semibold", design: "rounded" }),
			monospacedDigit(),
			multilineTextAlignment("trailing"),
			foregroundStyle(
				isPaused ? { type: "hierarchical", style: "secondary" } : color,
			),
			...(width ? [frame({ width, alignment: "trailing" })] : []),
		];
		if (isRunning) {
			return <Text timerInterval={interval} countsDown modifiers={modifiers} />;
		}
		return (
			<Text modifiers={modifiers}>{isOver ? "0:00" : props.remaining}</Text>
		);
	};

	// The share left: emptied by the system while it runs, fixed while paused, empty once over. Without
	// its labels: the system would repeat the time under the bar
	const bar = (color: string) =>
		isRunning ? (
			<ProgressView
				timerInterval={interval}
				countsDown
				modifiers={[progressViewStyle("linear"), labelsHidden(), tint(color)]}
			/>
		) : (
			<ProgressView
				value={isOver ? 0 : props.progress}
				modifiers={[progressViewStyle("linear"), labelsHidden(), tint(color)]}
			/>
		);

	const ring = (color: string) =>
		isRunning ? (
			<ProgressView
				timerInterval={interval}
				countsDown
				modifiers={[progressViewStyle("circular"), labelsHidden(), tint(color)]}
			/>
		) : (
			<Image systemName={symbol} color={color} />
		);

	return {
		banner: (
			<VStack
				alignment="leading"
				spacing={10}
				modifiers={[padding({ horizontal: 18, vertical: 14 })]}
			>
				<HStack spacing={12}>
					<Image systemName={symbol} color={accent} size={28} />
					<VStack alignment="leading" spacing={2}>
						<Text modifiers={[font({ textStyle: "headline" }), lineLimit(1)]}>
							{title}
						</Text>
						{line !== "" && (
							<Text
								modifiers={[
									font({ textStyle: "subheadline" }),
									secondary,
									lineLimit(1),
								]}
							>
								{line}
							</Text>
						)}
					</VStack>
					<Spacer />
					{digits(40, accent)}
				</HStack>
				{bar(accent)}
			</VStack>
		),
		compactLeading: <Image systemName={symbol} color={islandAccent} />,
		compactTrailing: digits(15, islandAccent, 52),
		minimal: ring(islandAccent),
		expandedLeading: (
			<HStack spacing={8} modifiers={[padding({ leading: 4 })]}>
				<Image systemName={symbol} color={islandAccent} size={22} />
				<VStack alignment="leading" spacing={0}>
					<Text modifiers={[font({ textStyle: "headline" }), lineLimit(1)]}>
						{title}
					</Text>
					{status !== "" && (
						<Text
							modifiers={[
								font({ textStyle: "caption" }),
								secondary,
								lineLimit(1),
							]}
						>
							{status}
						</Text>
					)}
				</VStack>
			</HStack>
		),
		expandedTrailing: digits(34, islandAccent, 110),
		expandedBottom: (
			<VStack
				alignment="leading"
				spacing={6}
				modifiers={[padding({ horizontal: 4, top: 4 })]}
			>
				{bar(islandAccent)}
				{props.detail !== "" && (
					<Text
						modifiers={[
							font({ textStyle: "subheadline" }),
							secondary,
							lineLimit(1),
						]}
					>
						{props.detail}
					</Text>
				)}
			</VStack>
		),
	};
}
