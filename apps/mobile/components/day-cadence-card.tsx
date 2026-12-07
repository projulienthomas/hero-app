import { Minus, Plus } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { Chip } from "@/components/chip";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { cadenceText } from "@/lib/pathway/cadence";
import { useSetDayCadence } from "@/lib/queries/programs";
import type { DayCadence } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

const CADENCES: { value: DayCadence; label: string }[] = [
	{ value: "free", label: "Libre" },
	{ value: "per_day", label: "Chaque jour" },
	{ value: "per_week", label: "Chaque semaine" },
];

// Bounds checked again by the database (program_days_cadence_shape)
const MAX_COUNT: Record<DayCadence, number> = {
	free: 0,
	per_day: 12,
	per_week: 7,
};

const GAPS: (number | null)[] = [null, 4, 8, 12, 24, 48, 72];

type Cadence = {
	cadence: DayCadence;
	count: number | null;
	minGapHours: number | null;
};

// The cadence of a program day: free (it comes in the program's rotation), n times a day or n times a
// week, with an optional delay between two of its sessions. Saved at each change. `canChange` lets the
// screen refuse a change that would reload the day over unsaved edits.
export function DayCadenceCard(props: {
	day: {
		id: string;
		cadence: DayCadence;
		cadence_count: number | null;
		min_gap_hours: number | null;
	};
	canChange: () => boolean;
}) {
	const colors = useThemeColors();
	const setDayCadence = useSetDayCadence();
	const saved: Cadence = {
		cadence: props.day.cadence,
		count: props.day.cadence_count,
		minGapHours: props.day.min_gap_hours,
	};
	// Shown at once while it is saved; the screen mounts this card again once the day reloads
	const [shown, setShown] = useState(saved);

	const change = (next: Cadence) => {
		if (!props.canChange()) return;
		setShown(next);
		setDayCadence.mutate(
			{ id: props.day.id, ...next },
			{
				onError: (error) => {
					setShown(saved);
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer la cadence."),
					);
				},
			},
		);
	};

	const max = MAX_COUNT[shown.cadence];
	const count = shown.count ?? 1;
	const stepper = (offset: -1 | 1, label: string) => {
		const disabled = offset < 0 ? count <= 1 : count >= max;
		const Icon = offset < 0 ? Minus : Plus;
		return (
			<Pressable
				onPress={() => change({ ...shown, count: count + offset })}
				disabled={disabled}
				accessibilityRole="button"
				accessibilityLabel={label}
				accessibilityState={{ disabled }}
				hitSlop={6}
				className="h-9 w-9 items-center justify-center rounded-lg bg-default"
			>
				<Icon
					size={16}
					color={disabled ? colors.mutedForeground : colors.foreground}
					opacity={disabled ? 0.4 : 1}
				/>
			</Pressable>
		);
	};

	return (
		<View className="mb-4 gap-3 rounded-xl border border-border bg-surface p-4">
			<View className="gap-0.5">
				<Text className="text-base font-semibold">Cadence</Text>
				<Text className="text-sm text-muted">
					{shown.cadence === "free"
						? "Ce jour vient à son tour dans le programme."
						: shown.cadence === "per_day"
							? "Ce jour apparaît dans « Aujourd’hui » sur l’accueil."
							: "Ce jour apparaît dans « Cette semaine » sur l’accueil."}
				</Text>
			</View>

			<View className="flex-row flex-wrap gap-2">
				{CADENCES.map((option) => (
					<Chip
						key={option.value}
						label={option.label}
						isSelected={shown.cadence === option.value}
						onPress={() =>
							shown.cadence !== option.value &&
							change({
								...shown,
								cadence: option.value,
								count:
									option.value === "free"
										? null
										: Math.min(shown.count ?? 1, MAX_COUNT[option.value]),
							})
						}
					/>
				))}
			</View>

			{shown.cadence !== "free" && (
				<View className="flex-row items-center gap-3">
					{stepper(-1, "Une fois de moins")}
					<Text className="flex-1 text-center text-base">
						{count} fois par {shown.cadence === "per_day" ? "jour" : "semaine"}
					</Text>
					{stepper(1, "Une fois de plus")}
				</View>
			)}

			<View className="gap-2">
				<Text className="text-sm text-muted">
					Délai minimal entre deux séances
				</Text>
				<View className="flex-row flex-wrap gap-2">
					{[
						...GAPS,
						// A delay set elsewhere (an import) stays visible
						...(shown.minGapHours !== null && !GAPS.includes(shown.minGapHours)
							? [shown.minGapHours]
							: []),
					].map((gap) => (
						<Chip
							key={gap ?? "none"}
							label={gap === null ? "Aucun" : `${gap} h`}
							isSelected={shown.minGapHours === gap}
							onPress={() =>
								shown.minGapHours !== gap &&
								change({ ...shown, minGapHours: gap })
							}
						/>
					))}
				</View>
			</View>

			<Text className="text-xs text-muted">
				{cadenceText(shown.cadence, shown.count, shown.minGapHours)}
			</Text>
		</View>
	);
}
