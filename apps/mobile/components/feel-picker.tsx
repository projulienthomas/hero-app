import { Input } from "heroui-native";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import {
	FEEL_LEVELS,
	FEEL_NOTE_MAX_LENGTH,
	type Feel,
} from "@/lib/session/feel";
import {
	exceededText,
	toleranceStatus,
	toleranceText,
	type Tolerance,
} from "@/lib/session/tolerance";
import { cn } from "@/lib/utils";

const SCORES = Array.from({ length: 11 }, (_, i) => i);

function Chip(props: {
	label: string;
	isSelected: boolean;
	onPress: () => void;
	accessibilityLabel?: string;
}) {
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityState={{ selected: props.isSelected }}
			accessibilityLabel={props.accessibilityLabel}
			className={cn(
				"min-w-9 items-center rounded-lg border px-3 py-1.5",
				props.isSelected
					? "border-foreground bg-foreground"
					: "border-border bg-default/30",
			)}
		>
			<Text
				className={cn(
					"text-sm",
					props.isSelected ? "font-medium text-background" : "text-foreground",
				)}
			>
				{props.label}
			</Text>
		</Pressable>
	);
}

// A row of scores from 0 to 10; a second tap on the selected one clears it
function ScoreRow(props: {
	label: string;
	value: number | null;
	onChange: (value: number | null) => void;
}) {
	return (
		<View className="gap-1.5">
			<Text className="text-sm text-muted">{props.label}</Text>
			<View className="flex-row flex-wrap gap-1.5">
				{SCORES.map((score) => (
					<Chip
						key={score}
						label={String(score)}
						accessibilityLabel={`${props.label} ${score} sur 10`}
						isSelected={props.value === score}
						onPress={() => props.onChange(props.value === score ? null : score)}
					/>
				))}
			</View>
		</View>
	);
}

// A short yes / no question; a second tap on the selected answer clears it
function YesNoRow(props: {
	label: string;
	value: boolean | undefined;
	onChange: (value: boolean | undefined) => void;
}) {
	return (
		<View className="gap-1.5">
			<Text className="text-sm text-muted">{props.label}</Text>
			<View className="flex-row gap-2">
				{[
					{ value: true, label: "Oui" },
					{ value: false, label: "Non" },
				].map((option) => (
					<Chip
						key={option.label}
						label={option.label}
						accessibilityLabel={`${props.label} ${option.label}`}
						isSelected={props.value === option.value}
						onPress={() =>
							props.onChange(
								props.value === option.value ? undefined : option.value,
							)
						}
					/>
				))}
			</View>
		</View>
	);
}

/** What the picker edits: the effort and the feel, both optional */
export type FeelValue = { effort: number | null; feel: Feel | null };

// The « Ressenti » in one tap (RAS, gêne légère, douleur), then, if wanted, a pain from 0 to 10 and a
// note; with `showEffort`, the « Effort » from 0 to 10 first. Nothing is required. With the slot's
// tolerance (lib/session/tolerance.ts), its limits, two yes / no questions (came back down in time, and
// stronger the next day, which can be answered later), and the user's own consequence once the feel
// goes past it, word for word.
export function FeelPicker(props: {
	value: FeelValue;
	onChange: (value: FeelValue) => void;
	showEffort?: boolean;
	tolerance?: Tolerance | null;
}) {
	const feel = props.value.feel ?? {};
	const setFeel = (changes: Partial<Feel>) => {
		const next: Feel = { ...feel, ...changes };
		for (const key of Object.keys(next))
			if (next[key] === undefined) delete next[key];
		props.onChange({
			...props.value,
			feel: Object.keys(next).length > 0 ? next : null,
		});
	};

	const tolerance = props.tolerance ?? null;
	const limits = toleranceText(tolerance);
	const felt = feel.level === "discomfort" || feel.level === "pain";
	const exceeded = toleranceStatus(tolerance, props.value.feel) === "exceeded";

	return (
		<View className="gap-3">
			{props.showEffort && (
				<ScoreRow
					label="Effort"
					value={props.value.effort}
					onChange={(effort) => props.onChange({ ...props.value, effort })}
				/>
			)}
			<View className="gap-1.5">
				<Text className="text-sm text-muted">Ressenti</Text>
				<View className="flex-row flex-wrap gap-2">
					{FEEL_LEVELS.map((level) => (
						<Chip
							key={level.value}
							label={level.label}
							isSelected={feel.level === level.value}
							onPress={() =>
								setFeel(
									feel.level === level.value
										? { level: undefined, pain: undefined }
										: {
												level: level.value,
												pain: level.value === "pain" ? feel.pain : undefined,
											},
								)
							}
						/>
					))}
				</View>
			</View>
			{feel.level === "pain" && (
				<>
					<ScoreRow
						label="Douleur"
						value={feel.pain ?? null}
						onChange={(pain) => setFeel({ pain: pain ?? undefined })}
					/>
					<Input
						variant="secondary"
						value={feel.note ?? ""}
						onChangeText={(note) => setFeel({ note: note || undefined })}
						maxLength={FEEL_NOTE_MAX_LENGTH}
						placeholder="Noter (facultatif)"
						accessibilityLabel="Note sur le ressenti"
					/>
				</>
			)}
			{limits && (
				<Text className="text-sm text-muted">Tolérance : {limits}</Text>
			)}
			{felt && tolerance?.recovery_minutes !== undefined && (
				<YesNoRow
					label={`Revenue en ${tolerance.recovery_minutes} min ?`}
					value={feel.recovered}
					onChange={(recovered) => setFeel({ recovered })}
				/>
			)}
			{tolerance?.next_day && (
				<YesNoRow
					label="Plus forte le lendemain ?"
					value={feel.worse_next_day}
					onChange={(worse_next_day) => setFeel({ worse_next_day })}
				/>
			)}
			{exceeded && (
				<View className="rounded-lg border border-danger bg-danger/10 p-3">
					<Text className="text-sm text-foreground">
						{exceededText(tolerance)}
					</Text>
				</View>
			)}
		</View>
	);
}
