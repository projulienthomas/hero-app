import { InputGroup } from "heroui-native";
import { Check } from "lucide-react-native";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { Indicator } from "@/lib/journal/indicators";
import { scaleColumns } from "@/lib/journal/questions";
import type { RawValue } from "@/lib/journal/use-journal-day";
import {
	choiceRows,
	choicesOf,
	formatNumber,
	numberPlaceholder,
	scaleSteps,
	type EntryValue,
} from "@/lib/journal/values";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// Past this text size, fewer cases per row
const LARGE_TEXT = 1.4;
// More choices than this go in two columns when their labels are short
const ONE_COLUMN = 6;
const SHORT_LABEL = 14;

type AnswerProps = {
	indicator: Indicator;
	/** The value stored for the day shown, null when there is none */
	value: EntryValue | null;
	/** Saves a value and stays on the question; false when it does not fit */
	onSave: (raw: RawValue) => boolean;
	/** Saves a value and goes to the next question */
	onAnswer: (raw: RawValue) => void;
	/** Goes to the next question */
	onNext: () => void;
	/** Saves what was still being typed when the question goes away */
	onLeave: (raw: RawValue) => void;
	/** The question was passed over: what was being typed is not an answer */
	isDiscarded: RefObject<boolean>;
	/** Opens the keyboard at once: reached from the question before */
	autoFocus: boolean;
};

// One large case: filled once chosen, with a box when several can be ticked
function AnswerCase(props: {
	label: string;
	accessibilityLabel: string;
	isSelected: boolean;
	kind: "number" | "single" | "multiple";
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const multiple = props.kind === "multiple";
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole={multiple ? "checkbox" : "button"}
			accessibilityLabel={props.accessibilityLabel}
			accessibilityState={
				multiple
					? { checked: props.isSelected }
					: { selected: props.isSelected }
			}
			className={cn(
				"min-h-14 flex-1 flex-row items-center gap-3 rounded-xl active:opacity-70",
				multiple ? "px-4 py-3" : "justify-center px-2 py-3",
				props.isSelected ? "bg-accent" : "bg-default",
			)}
		>
			{multiple && (
				<View
					className={cn(
						"h-6 w-6 items-center justify-center rounded-md border-2",
						props.isSelected ? "border-accent-foreground" : "border-muted",
					)}
				>
					{props.isSelected && (
						<Check size={16} color={colors.accentForeground} strokeWidth={3} />
					)}
				</View>
			)}
			<Text
				numberOfLines={props.kind === "number" ? 1 : undefined}
				adjustsFontSizeToFit={props.kind === "number"}
				minimumFontScale={0.7}
				className={cn(
					"font-medium",
					props.kind === "number" ? "text-xl" : "text-base",
					multiple ? "flex-1" : "text-center",
					props.isSelected ? "text-accent-foreground" : "text-foreground",
				)}
			>
				{props.label}
			</Text>
		</Pressable>
	);
}

// Rows of cases of the same width, the last row keeping the width of the others
function Grid<T extends string | number>(props: {
	items: T[];
	columns: number;
	children: (item: T) => React.JSX.Element;
}) {
	return (
		<View className="gap-2">
			{choiceRows(props.items, props.columns).map((row) => (
				<View key={row[0]} className="flex-row gap-2">
					{row.map((item) => (
						<View key={item} className="flex-1">
							{props.children(item)}
						</View>
					))}
					{Array.from({ length: props.columns - row.length }, (_, index) => (
						<View key={`empty-${index}`} className="flex-1" />
					))}
				</View>
			))}
		</View>
	);
}

function NextButton(props: { isDisabled: boolean; onPress: () => void }) {
	return (
		<Button isDisabled={props.isDisabled} onPress={props.onPress}>
			<Button.Label>Suivant</Button.Label>
		</Button>
	);
}

// A number, typed. Saved by « Suivant », and also when the keyboard or the question goes away: what
// was typed is never lost.
function NumberAnswer(props: AnswerProps) {
	const stored =
		props.value === null || props.value.value_number === null
			? ""
			: formatNumber(props.value.value_number);
	const [text, setText] = useState(stored);
	// What is typed and what was last saved, for the save on unmount
	const typed = useRef({ text: stored, sent: stored });
	const onLeave = useRef(props.onLeave);

	const submit = (): boolean => {
		const value = typed.current.text.trim();
		if (value === typed.current.sent) return true;
		if (!props.onSave(value)) return false;
		typed.current.sent = value;
		return true;
	};
	const next = () => {
		if (submit()) props.onNext();
	};

	useEffect(
		() => () => {
			const value = typed.current.text.trim();
			if (props.isDiscarded.current || value === typed.current.sent) return;
			onLeave.current(value);
		},
		[],
	);

	const indicator = props.indicator;
	// Without a minimum at zero or above, the value may be negative: a keyboard with a minus sign
	const isPositive = indicator.min_value !== null && indicator.min_value >= 0;
	return (
		<View className="gap-4">
			<InputGroup>
				<InputGroup.Input
					className="h-16 border border-muted/50 text-center text-2xl"
					value={text}
					onChangeText={(value) => {
						typed.current.text = value;
						setText(value);
					}}
					onBlur={submit}
					onSubmitEditing={next}
					autoFocus={props.autoFocus}
					placeholder={numberPlaceholder(indicator)}
					keyboardType={isPositive ? "decimal-pad" : "numbers-and-punctuation"}
					// On a number pad, iOS would add a bar of its own over « Passer »
					returnKeyType={isPositive ? undefined : "next"}
					selectTextOnFocus
					accessibilityLabel={
						indicator.unit
							? `${indicator.name}, en ${indicator.unit}`
							: indicator.name
					}
				/>
				{indicator.unit && (
					<InputGroup.Suffix isDecorative className="pr-4">
						<Text className="text-lg text-muted">{indicator.unit}</Text>
					</InputGroup.Suffix>
				)}
			</InputGroup>
			<NextButton isDisabled={text.trim() === ""} onPress={next} />
		</View>
	);
}

// The answer to one question of the journal, in large cases. One tap on a scale, a yes / no or a single
// choice answers and moves on; a number and a multiple choice end with « Suivant ».
export function JournalAnswer(props: AnswerProps) {
	const { fontScale } = useWindowDimensions();
	const largeText = fontScale >= LARGE_TEXT;
	const indicator = props.indicator;

	if (indicator.kind === "number") return <NumberAnswer {...props} />;

	if (indicator.kind === "scale") {
		const steps = scaleSteps(indicator);
		return (
			<Grid items={steps} columns={scaleColumns(steps.length, largeText)}>
				{(step) => (
					<AnswerCase
						kind="number"
						label={String(step)}
						accessibilityLabel={`${step} sur ${steps[steps.length - 1]}`}
						isSelected={props.value?.value_number === step}
						onPress={() => props.onAnswer(step)}
					/>
				)}
			</Grid>
		);
	}

	if (indicator.kind === "yes_no") {
		return (
			<View className="flex-row gap-2">
				{[
					{ label: "Oui", stored: 1, raw: true },
					{ label: "Non", stored: 0, raw: false },
				].map((option) => (
					<AnswerCase
						key={option.label}
						kind="single"
						label={option.label}
						accessibilityLabel={option.label}
						isSelected={props.value?.value_number === option.stored}
						onPress={() => props.onAnswer(option.raw)}
					/>
				))}
			</View>
		);
	}

	const ticked = props.value ? choicesOf(props.value) : [];
	const multiple = indicator.multiple === true;
	const choices = indicator.choices;
	const twoColumns =
		choices.length > ONE_COLUMN &&
		!largeText &&
		choices.every((choice) => choice.length <= SHORT_LABEL);
	const toggle = (choice: string) => {
		// A choice removed since from the indicator goes away with the first change
		const next = choices.filter(
			(item) => ticked.includes(item) !== (item === choice),
		);
		props.onSave(next.length > 0 ? next : null);
	};
	return (
		<View className="gap-4">
			<Grid items={choices} columns={twoColumns ? 2 : 1}>
				{(choice) => (
					<AnswerCase
						kind={multiple ? "multiple" : "single"}
						label={choice}
						accessibilityLabel={choice}
						isSelected={ticked.includes(choice)}
						onPress={() => (multiple ? toggle(choice) : props.onAnswer(choice))}
					/>
				)}
			</Grid>
			{multiple && (
				<NextButton isDisabled={ticked.length === 0} onPress={props.onNext} />
			)}
		</View>
	);
}
