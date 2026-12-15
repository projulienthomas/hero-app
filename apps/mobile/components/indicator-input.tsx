import { Input } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { Chip } from "@/components/chip";
import { IndicatorName } from "@/components/indicator-help";
import { Text } from "@/components/ui/text";
import type { Indicator } from "@/lib/journal/indicators";
import {
	choicesOf,
	displayValue,
	formatNumber,
	scaleSteps,
	type EntryValue,
} from "@/lib/journal/values";

// A scale up to this many values fits one row on a phone; a longer one wraps
const ONE_ROW_STEPS = 11;

type InputProps = {
	indicator: Indicator;
	/** The value stored for the day shown, null when there is none */
	value: EntryValue | null;
	/** A tapped or typed value, the choices ticked of a multiple choice; null clears it */
	onChange: (raw: number | string | boolean | string[] | null) => void;
};

// The field of a number: typed freely, saved when the keyboard is dismissed. Mounted again (by its
// key) when the stored value changes, so it always starts from what is saved.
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
		<View className="flex-row items-center gap-2">
			<Input
				className="w-24 text-center"
				value={text}
				onChangeText={(value) => {
					typed.current.text = value;
					setText(value);
				}}
				onBlur={submit}
				onSubmitEditing={submit}
				placeholder="–"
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
				<Text className="text-muted">{props.indicator.unit}</Text>
			)}
		</View>
	);
}

// One indicator of the journal with the control of its kind: a row of values for a scale, a field for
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
					<IndicatorName
						indicator={indicator}
						className="text-base font-medium"
					/>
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

	const steps = indicator.kind === "scale" ? scaleSteps(indicator) : [];
	const oneRow = steps.length <= ONE_ROW_STEPS;

	return (
		<View className="gap-2">
			<View className="flex-row items-baseline justify-between gap-4">
				<IndicatorName
					indicator={indicator}
					className="text-base font-medium"
				/>
				{indicator.kind === "scale" && (
					<Text className="text-sm text-muted">
						{current
							? `${displayValue(indicator, current)} / ${indicator.max_value}`
							: `${indicator.min_value} à ${indicator.max_value}`}
					</Text>
				)}
			</View>

			{indicator.kind === "scale" && (
				<View
					className={oneRow ? "flex-row gap-1" : "flex-row flex-wrap gap-1"}
				>
					{steps.map((step) => {
						const selected = current?.value_number === step;
						return (
							<Chip
								key={step}
								tone="accent"
								label={String(step)}
								accessibilityLabel={`${indicator.name} : ${step}`}
								isSelected={selected}
								onPress={() => props.onChange(selected ? null : step)}
								className={
									oneRow ? "flex-1 h-10 px-0 py-0" : "h-10 w-10 px-0 py-0"
								}
							/>
						);
					})}
				</View>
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
								label={option.label}
								accessibilityLabel={`${indicator.name} : ${option.label}`}
								isSelected={selected}
								onPress={() => props.onChange(selected ? null : option.raw)}
								className="min-w-20"
							/>
						);
					})}
				</View>
			)}

			{indicator.kind === "choice" && indicator.multiple && (
				<View className="flex-row flex-wrap gap-2">
					{/* Several boxes: a tap ticks or unticks one; a choice removed since stays, to untick */}
					{[
						...indicator.choices,
						...(current ? choicesOf(current) : []).filter(
							(choice) => !indicator.choices.includes(choice),
						),
					].map((choice) => {
						const ticked = current ? choicesOf(current) : [];
						const selected = ticked.includes(choice);
						return (
							<Chip
								key={choice}
								tone="accent"
								label={choice}
								accessibilityLabel={`${indicator.name} : ${choice}`}
								isSelected={selected}
								onPress={() => {
									const next = selected
										? ticked.filter((item) => item !== choice)
										: [...ticked, choice];
									props.onChange(
										next.filter((item) => indicator.choices.includes(item))
											.length > 0
											? next.filter((item) => indicator.choices.includes(item))
											: null,
									);
								}}
							/>
						);
					})}
				</View>
			)}

			{indicator.kind === "choice" && !indicator.multiple && (
				<View className="flex-row flex-wrap gap-2">
					{indicator.choices.map((choice) => {
						const selected = current?.value_text === choice;
						return (
							<Chip
								key={choice}
								tone="accent"
								label={choice}
								accessibilityLabel={`${indicator.name} : ${choice}`}
								isSelected={selected}
								onPress={() => props.onChange(selected ? null : choice)}
							/>
						);
					})}
					{/* A value whose choice was removed since: shown so it can be cleared */}
					{current?.value_text &&
						!indicator.choices.includes(current.value_text) && (
							<Chip
								tone="accent"
								label={current.value_text}
								isSelected
								onPress={() => props.onChange(null)}
							/>
						)}
				</View>
			)}
			{error}
		</View>
	);
}
