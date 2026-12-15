import { InputGroup } from "heroui-native";
import { Check } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { Chip, type ChipEdge } from "@/components/chip";
import { Text } from "@/components/ui/text";
import type { Indicator } from "@/lib/journal/indicators";
import {
	choiceLayout,
	choiceRows,
	choicesOf,
	displayValue,
	formatNumber,
	numberPlaceholder,
	scaleSteps,
	type EntryValue,
} from "@/lib/journal/values";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// A scale up to this many values fits one row of joined cases on a phone; a longer one takes rows
// of this many
const ROW_STEPS = 11;

type InputProps = {
	indicator: Indicator;
	/** The value stored for the day shown, null when there is none */
	value: EntryValue | null;
	/** A tapped or typed value, the choices ticked of a multiple choice; null clears it */
	onChange: (raw: number | string | boolean | string[] | null) => void;
};

// The edge of a case in its row, for its rounded corners and its left border
function edgeOf(index: number, count: number): ChipEdge {
	if (count === 1) return "only";
	if (index === 0) return "start";
	return index === count - 1 ? "end" : "middle";
}

// The name of an indicator. Its row keeps room after the text for one more element (a help button).
function IndicatorName(props: { name: string }) {
	return (
		<View className="flex-1 flex-row items-center gap-2">
			<Text className="shrink text-base font-medium">{props.name}</Text>
		</View>
	);
}

// The field of a number: typed freely, saved when the keyboard is dismissed. Mounted again (by its
// key) when the stored value changes, so it always starts from what is saved. Its bounds, when it
// has both, are its placeholder; its unit sits inside it.
function NumberField(props: InputProps) {
	const stored =
		props.value === null || props.value.value_number === null
			? ""
			: formatNumber(props.value.value_number);
	const [text, setText] = useState(stored);
	// What is typed and what was last sent, for the save on unmount
	const typed = useRef({ text: stored, sent: stored });
	const onChange = useRef(props.onChange);

	const submit = () => {
		const value = typed.current.text.trim();
		if (value === typed.current.sent) return;
		typed.current.sent = value;
		onChange.current(value);
	};

	// Changing day while the field still has the keyboard: the typed value is saved, not lost
	useEffect(() => submit, []);

	// Without a minimum at zero or above, the value may be negative: a keyboard with a minus sign
	const min = props.indicator.min_value;
	return (
		<InputGroup className="w-28">
			<InputGroup.Input
				className="border border-muted/50 text-center"
				value={text}
				onChangeText={(value) => {
					typed.current.text = value;
					setText(value);
				}}
				onBlur={submit}
				onSubmitEditing={submit}
				placeholder={numberPlaceholder(props.indicator)}
				keyboardType={
					min !== null && min >= 0 ? "decimal-pad" : "numbers-and-punctuation"
				}
				returnKeyType="done"
				selectTextOnFocus
				accessibilityLabel={
					props.indicator.unit
						? `${props.indicator.name}, en ${props.indicator.unit}`
						: props.indicator.name
				}
			/>
			{props.indicator.unit && (
				<InputGroup.Suffix isDecorative className="pr-3">
					<Text className="text-muted">{props.indicator.unit}</Text>
				</InputGroup.Suffix>
			)}
		</InputGroup>
	);
}

// A scale: joined cases 44 pt high, the chosen one filled; its two ends recalled under the row when
// it goes below zero
function ScaleField(props: InputProps) {
	const indicator = props.indicator;
	const steps = scaleSteps(indicator);
	const rows = choiceRows(steps, ROW_STEPS);
	return (
		<View className="gap-1">
			{rows.map((row) => (
				<View key={row[0]} className="flex-row">
					{row.map((step, index) => {
						const selected = props.value?.value_number === step;
						return (
							<Chip
								key={step}
								tone="accent"
								shape="joined"
								edge={edgeOf(index, row.length)}
								label={String(step)}
								accessibilityLabel={`${indicator.name} : ${step}`}
								isSelected={selected}
								onPress={() => props.onChange(selected ? null : step)}
							/>
						);
					})}
					{/* A shorter last row keeps the width of the cases above */}
					{rows.length > 1 &&
						Array.from({ length: ROW_STEPS - row.length }, (_, index) => (
							<View key={`empty-${index}`} className="flex-1" />
						))}
				</View>
			))}
			{(indicator.min_value ?? 0) < 0 && (
				<View className="flex-row justify-between" accessibilityElementsHidden>
					<Text className="text-sm text-muted">{steps[0]}</Text>
					<Text className="text-sm text-muted">
						{`${steps[steps.length - 1] > 0 ? "+" : ""}${steps[steps.length - 1]}`}
					</Text>
				</View>
			)}
		</View>
	);
}

// One line of a list of choices: its label and, chosen, a tick; a multiple choice shows its box
function ChoiceLine(props: {
	label: string;
	accessibilityLabel: string;
	isSelected: boolean;
	isMultiple: boolean;
	isFirst: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole={props.isMultiple ? "checkbox" : "radio"}
			accessibilityLabel={props.accessibilityLabel}
			accessibilityState={
				props.isMultiple
					? { checked: props.isSelected }
					: { selected: props.isSelected }
			}
			className={cn(
				"min-h-11 flex-row items-center gap-3 px-3 py-2 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Text className="flex-1 text-foreground">{props.label}</Text>
			{props.isMultiple ? (
				<View
					className={cn(
						"h-6 w-6 items-center justify-center rounded-md border",
						props.isSelected
							? "border-accent bg-accent"
							: "border-muted/50 bg-surface",
					)}
				>
					{props.isSelected && (
						<Check
							size={16}
							color={colors.accentForeground}
							strokeWidth={2.75}
						/>
					)}
				</View>
			) : (
				props.isSelected && (
					<Check size={20} color={colors.brand} strokeWidth={2.5} />
				)
			)}
		</Pressable>
	);
}

// The choices of an indicator, one or several, in equal boxes or a list (`choiceLayout`). A choice
// removed since but still stored is shown too, so it can be cleared.
function ChoiceField(props: InputProps) {
	const indicator = props.indicator;
	const ticked = props.value ? choicesOf(props.value) : [];
	const options = [
		...indicator.choices,
		...ticked.filter((choice) => !indicator.choices.includes(choice)),
	];
	const layout = choiceLayout(options);

	const toggle = (choice: string) => {
		const selected = ticked.includes(choice);
		if (!indicator.multiple) {
			props.onChange(selected ? null : choice);
			return;
		}
		// Several boxes: a tap ticks or unticks one; a removed choice can only be unticked
		const next = (
			selected ? ticked.filter((item) => item !== choice) : [...ticked, choice]
		).filter((item) => indicator.choices.includes(item));
		props.onChange(next.length > 0 ? next : null);
	};

	const box = (choice: string) => (
		<Chip
			key={choice}
			tone="accent"
			shape="cell"
			label={choice}
			accessibilityLabel={`${indicator.name} : ${choice}`}
			isSelected={ticked.includes(choice)}
			onPress={() => toggle(choice)}
		/>
	);

	if (layout.kind === "list") {
		return (
			<View className="overflow-hidden rounded-lg border border-muted/50 bg-surface">
				{options.map((choice, index) => (
					<ChoiceLine
						key={choice}
						label={choice}
						accessibilityLabel={`${indicator.name} : ${choice}`}
						isSelected={ticked.includes(choice)}
						isMultiple={indicator.multiple === true}
						isFirst={index === 0}
						onPress={() => toggle(choice)}
					/>
				))}
			</View>
		);
	}

	const columns = layout.kind === "grid" ? layout.columns : options.length;
	const rows = choiceRows(options, Math.max(columns, 1));
	return (
		<View className="gap-2">
			{rows.map((row) => (
				<View key={row[0]} className="flex-row gap-2">
					{row.map(box)}
					{/* The last row of a grid keeps the width of the boxes above */}
					{Array.from({ length: columns - row.length }, (_, index) => (
						<View key={`empty-${index}`} className="flex-1" />
					))}
				</View>
			))}
		</View>
	);
}

// One indicator of the journal with the control of its kind: a row of cases for a scale, a field for
// a number, Oui / Non, or the choices. Tapping the selected value clears it.
export function IndicatorInput(props: InputProps & { error?: string }) {
	const indicator = props.indicator;
	const current = props.value;
	const error = props.error ? (
		<Text className="text-sm text-danger" accessibilityRole="alert">
			{props.error}
		</Text>
	) : null;

	if (indicator.kind === "number") {
		return (
			<View className="gap-1">
				<View className="flex-row items-center justify-between gap-4">
					<IndicatorName name={indicator.name} />
					<NumberField
						key={`${indicator.id}:${current?.value_number ?? ""}`}
						indicator={indicator}
						value={current}
						onChange={props.onChange}
					/>
				</View>
				{error}
			</View>
		);
	}

	return (
		<View className="gap-2">
			<View className="flex-row items-center justify-between gap-4">
				<IndicatorName name={indicator.name} />
				{indicator.kind === "scale" && (
					<Text
						className={cn(
							"text-sm",
							current ? "font-medium text-foreground" : "text-muted",
						)}
					>
						{current
							? `${displayValue(indicator, current)} / ${indicator.max_value}`
							: `${indicator.min_value} à ${indicator.max_value}`}
					</Text>
				)}
			</View>

			{indicator.kind === "scale" && (
				<ScaleField
					indicator={indicator}
					value={current}
					onChange={props.onChange}
				/>
			)}

			{indicator.kind === "yes_no" && (
				<View className="flex-row gap-2">
					{[
						{ label: "Oui", stored: 1, raw: true },
						{ label: "Non", stored: 0, raw: false },
					].map((option) => {
						const selected = current?.value_number === option.stored;
						return (
							<Chip
								key={option.label}
								tone="accent"
								shape="cell"
								label={option.label}
								accessibilityLabel={`${indicator.name} : ${option.label}`}
								isSelected={selected}
								onPress={() => props.onChange(selected ? null : option.raw)}
							/>
						);
					})}
				</View>
			)}

			{indicator.kind === "choice" && (
				<ChoiceField
					indicator={indicator}
					value={current}
					onChange={props.onChange}
				/>
			)}
			{error}
		</View>
	);
}
