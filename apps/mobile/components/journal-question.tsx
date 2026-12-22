import { Skeleton } from "heroui-native";
import { useEffect, useRef } from "react";
import {
	AccessibilityInfo,
	Pressable,
	View,
	type ViewInstance,
} from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";

import { IndicatorHelp } from "@/components/indicator-help";
import { JournalAnswer } from "@/components/journal-answer";
import { Text } from "@/components/ui/text";
import { groupLabel, type Indicator } from "@/lib/journal/indicators";
import type { RawValue } from "@/lib/journal/use-journal-day";
import type { EntryValue } from "@/lib/journal/values";
import { cn } from "@/lib/utils";

function TextButton(props: {
	label: string;
	isHidden?: boolean;
	onPress: () => void;
}) {
	// Hidden, it keeps its room: the other one does not move
	return (
		<Pressable
			onPress={props.onPress}
			disabled={props.isHidden}
			accessibilityRole="button"
			accessibilityElementsHidden={props.isHidden}
			importantForAccessibility={props.isHidden ? "no" : "auto"}
			className={cn(
				"min-h-11 justify-center px-2 active:opacity-70",
				props.isHidden && "opacity-0",
			)}
		>
			<Text className="text-base font-medium text-accent">{props.label}</Text>
		</Pressable>
	);
}

/** One question of the journal: where it stands, its name, its answer, and the way around it */
export function JournalQuestion(props: {
	indicator: Indicator;
	/** From 1 */
	position: number;
	total: number;
	/** « Matin », « Soir », « Cette semaine »; null for the whole day */
	scope: string | null;
	value: EntryValue | null;
	error?: string;
	/** Reached from another question: it slides in and VoiceOver follows it */
	hasMoved: boolean;
	onSave: (raw: RawValue) => boolean;
	onAnswer: (raw: RawValue) => void;
	/** A number still being typed when the question goes away: saved without coming back to it */
	onLeave: (raw: RawValue) => void;
	onNext: () => void;
	onSkip: () => void;
	/** null on the first question */
	onPrevious: (() => void) | null;
}) {
	const titleRef = useRef<ViewInstance>(null);
	const isDiscarded = useRef(false);
	const indicator = props.indicator;
	const context = [...new Set([props.scope, groupLabel(indicator.group_name)])]
		.filter(Boolean)
		.join(" · ");
	// A number and a multiple choice have their own « Suivant »
	const hasNext =
		indicator.kind === "number" ||
		(indicator.kind === "choice" && indicator.multiple === true);

	useEffect(() => {
		if (props.hasMoved && titleRef.current) {
			AccessibilityInfo.sendAccessibilityEvent(titleRef.current, "focus");
		}
	}, []);

	return (
		<View className="gap-4">
			<View className="gap-2">
				<Text
					className="text-center text-sm text-muted"
					maxFontSizeMultiplier={2}
				>
					Question {props.position} sur {props.total}
				</Text>
				<View
					className="h-1.5 flex-row overflow-hidden rounded-full bg-default"
					accessibilityElementsHidden
					importantForAccessibility="no-hide-descendants"
				>
					<View
						className="rounded-full bg-accent"
						style={{ width: `${(props.position / props.total) * 100}%` }}
					/>
				</View>
			</View>

			<Animated.View
				entering={props.hasMoved ? FadeInRight.duration(180) : undefined}
				className="gap-6 rounded-card bg-surface p-5"
			>
				<View className="gap-1">
					{context !== "" && (
						<Text className="text-sm text-muted">{context}</Text>
					)}
					<View className="flex-row items-center gap-2">
						<View ref={titleRef} accessible className="shrink">
							<Text
								className="text-2xl font-semibold"
								maxFontSizeMultiplier={2}
							>
								{indicator.name}
							</Text>
						</View>
						<IndicatorHelp indicator={indicator} />
					</View>
				</View>
				<JournalAnswer
					indicator={indicator}
					value={props.value}
					onSave={props.onSave}
					onAnswer={props.onAnswer}
					onNext={props.onNext}
					onLeave={props.onLeave}
					isDiscarded={isDiscarded}
					autoFocus={props.hasMoved}
				/>
				{props.error && (
					<Text className="text-sm text-danger" accessibilityRole="alert">
						{props.error}
					</Text>
				)}
			</Animated.View>

			<View className="flex-row flex-wrap justify-between">
				<TextButton
					label="Précédent"
					isHidden={props.onPrevious === null}
					onPress={() => props.onPrevious?.()}
				/>
				{props.value === null ? (
					<TextButton
						label="Passer"
						onPress={() => {
							isDiscarded.current = true;
							props.onSkip();
						}}
					/>
				) : (
					<TextButton
						label="Suivant"
						isHidden={hasNext}
						onPress={props.onNext}
					/>
				)}
			</View>
		</View>
	);
}

/** The shape of a question while the day loads, instead of a spinner: nothing jumps when it arrives */
export function JournalQuestionSkeleton() {
	return (
		<View
			className="gap-4"
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel="Chargement du journal"
		>
			<View className="items-center gap-3 pt-1">
				<Skeleton
					variant="pulse"
					className="h-3 w-28 rounded-full bg-muted/25"
				/>
				<Skeleton
					variant="pulse"
					className="h-1.5 w-full rounded-full bg-muted/25"
				/>
			</View>
			<View className="gap-6 rounded-card bg-surface p-5">
				<Skeleton
					variant="pulse"
					className="h-7 w-1/2 rounded-full bg-default"
				/>
				{[0, 1].map((row) => (
					<Skeleton
						key={row}
						variant="pulse"
						className="h-14 w-full rounded-xl bg-default"
					/>
				))}
			</View>
		</View>
	);
}
