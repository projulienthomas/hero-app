import { Check, ChevronRight, Clock, Play } from "lucide-react-native";
import {
	ActivityIndicator,
	Pressable,
	useWindowDimensions,
	View,
	type ViewProps,
} from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The pieces of the home screen and the Progression screen: a small uppercase label over one card of
// rows, each row a mark, a title, a sentence and one action.

// The React types React Native is built with
type Node = ViewProps["children"];

/** A section's small uppercase label, with an optional link on its right ("Tout voir ›") */
export function SectionLabel(props: {
	label: string;
	link?: { label: string; hint: string; onPress: () => void };
}) {
	const colors = useThemeColors();
	return (
		<View className="flex-row items-end justify-between gap-3 px-1">
			<Text
				maxFontSizeMultiplier={2}
				className="flex-1 text-xs font-medium uppercase tracking-[0.5px] text-muted"
				accessibilityRole="header"
			>
				{props.label}
			</Text>
			{props.link && (
				<Pressable
					onPress={props.link.onPress}
					accessibilityRole="link"
					accessibilityLabel={props.link.label}
					accessibilityHint={props.link.hint}
					hitSlop={8}
					className="flex-row items-center active:opacity-70"
				>
					<Text className="text-sm text-accent">{props.link.label}</Text>
					<ChevronRight size={15} color={colors.brand} />
				</Pressable>
			)}
		</View>
	);
}

/** A label and its card */
export function HomeSection(props: {
	label: string;
	link?: { label: string; hint: string; onPress: () => void };
	children: Node;
}) {
	return (
		<View className="gap-2">
			<SectionLabel label={props.label} link={props.link} />
			<View className="rounded-card bg-surface px-4">{props.children}</View>
		</View>
	);
}

/** The round mark at the start of a row: checked when done, a clock while waiting, empty otherwise */
export function RowMark(props: {
	state: "done" | "waiting" | "todo" | "next";
}) {
	const colors = useThemeColors();
	if (props.state === "done") {
		return (
			<View className="h-7 w-7 items-center justify-center rounded-full bg-accent">
				<Check size={15} color={colors.accentForeground} strokeWidth={2.75} />
			</View>
		);
	}
	if (props.state === "waiting") {
		return (
			<View className="h-7 w-7 items-center justify-center rounded-full bg-default">
				<Clock size={14} color={colors.mutedForeground} />
			</View>
		);
	}
	if (props.state === "next") {
		return (
			<View className="h-7 w-7 items-center justify-center rounded-full bg-default">
				<Play size={12} color={colors.mutedForeground} />
			</View>
		);
	}
	return <View className="h-7 w-7 rounded-full border-2 border-muted/50" />;
}

/**
 * One row of a card: a mark, a title and its sentence, read together by VoiceOver, then one action.
 * Rows after the first are separated by a hairline. With large text sizes the action goes under the
 * sentence, so neither is squeezed.
 */
export function HomeRow(props: {
	isFirst: boolean;
	mark: Node;
	title: string;
	/** A line over the title, smaller (the program of a day whose name another row shares) */
	overline?: string | null;
	subtitle?: string;
	/** What VoiceOver reads for the mark, the title and the sentence */
	accessibilityLabel: string;
	action?: Node;
	isDone?: boolean;
}) {
	const { fontScale } = useWindowDimensions();
	const stacked = fontScale >= 1.4;
	return (
		<View
			className={cn(
				"min-h-14 gap-3 py-3",
				stacked ? "items-start" : "flex-row items-center",
				!props.isFirst && "border-t border-border",
			)}
		>
			<View
				className={cn(
					"flex-row items-center gap-3",
					stacked ? "self-stretch" : "flex-1",
				)}
				accessible
				accessibilityLabel={props.accessibilityLabel}
			>
				{props.mark}
				<View className="flex-1 gap-0.5">
					{props.overline ? (
						<Text className="text-xs text-muted" numberOfLines={1}>
							{props.overline}
						</Text>
					) : null}
					<Text
						className={cn(
							"text-base font-medium",
							props.isDone && "text-muted",
						)}
						numberOfLines={2}
					>
						{props.title}
					</Text>
					{props.subtitle ? (
						<Text className="text-sm text-muted">{props.subtitle}</Text>
					) : null}
				</View>
			</View>
			{props.action && stacked ? (
				<View className="pl-10">{props.action}</View>
			) : (
				props.action
			)}
		</View>
	);
}

/** « Démarrer » or « Reprendre »: primary for what is due today, secondary for the week */
export function StartButton(props: {
	label: string;
	variant: "primary" | "secondary";
	isPending: boolean;
	isDisabled: boolean;
	accessibilityLabel: string;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const color =
		props.variant === "primary" ? colors.accentForeground : colors.foreground;
	return (
		<Button
			size="sm"
			variant={props.variant}
			onPress={props.onPress}
			isDisabled={props.isDisabled}
			accessibilityLabel={props.accessibilityLabel}
		>
			{props.isPending ? (
				<ActivityIndicator size="small" color={color} />
			) : (
				<Play size={13} color={color} fill={color} />
			)}
			<Button.Label>{props.label}</Button.Label>
		</Button>
	);
}
