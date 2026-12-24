import { ChevronDown, ChevronUp } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { IndicatorInput } from "@/components/indicator-input";
import { Text } from "@/components/ui/text";
import type { Indicator } from "@/lib/journal/indicators";
import type { RawValue } from "@/lib/journal/use-journal-day";
import type { EntryValue } from "@/lib/journal/values";
import { useThemeColors } from "@/lib/theme";

/**
 * The optional questions of a day (`isOptional`), folded in one line. Open, they can all be filled,
 * changed or cleared, at any time. Left empty, they are never said to be missing.
 */
export function JournalDetails(props: {
	indicators: Indicator[];
	valueOf: (indicator: Indicator) => EntryValue | null;
	errorOf: (indicator: Indicator) => string | undefined;
	onChange: (indicator: Indicator, raw: RawValue) => void;
}) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	if (props.indicators.length === 0) return null;
	const noted = props.indicators.filter(
		(indicator) => props.valueOf(indicator) !== null,
	).length;
	// An answer that could not be saved is never hidden by the fold
	const isShown =
		isOpen || props.indicators.some((indicator) => props.errorOf(indicator));
	const Chevron = isShown ? ChevronUp : ChevronDown;

	return (
		<View className="rounded-card bg-surface">
			<Pressable
				onPress={() => setIsOpen(!isOpen)}
				accessibilityRole="button"
				accessibilityState={{ expanded: isShown }}
				className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-70"
			>
				<View className="flex-1 gap-0.5">
					<Text className="text-base">
						{noted > 0 ? "Tes détails" : "Ajouter un détail"}
					</Text>
					<Text className="text-sm text-muted">
						{noted > 0
							? `${noted} noté${noted > 1 ? "s" : ""}, facultatif`
							: "Facultatif"}
					</Text>
				</View>
				<Chevron size={18} color={colors.mutedForeground} />
			</Pressable>
			{isShown &&
				props.indicators.map((indicator) => (
					<View key={indicator.id} className="border-t border-border p-4">
						<IndicatorInput
							indicator={indicator}
							value={props.valueOf(indicator)}
							error={props.errorOf(indicator)}
							onChange={(raw) => props.onChange(indicator, raw)}
						/>
					</View>
				))}
		</View>
	);
}
