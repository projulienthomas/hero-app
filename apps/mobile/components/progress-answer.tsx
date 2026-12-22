import { useRouter } from "expo-router";
import { ArrowRight } from "lucide-react-native";
import { View } from "react-native";

import { IndicatorName } from "@/components/indicator-help";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { Indicator } from "@/lib/journal/indicators";
import { displayValue, latestEntry, type Entry } from "@/lib/journal/values";
import {
	answerOf,
	answerText,
	averageText,
	type FollowedIndicator,
} from "@/lib/motivation/better";
import { plural } from "@/lib/pathway/explain";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// One followed indicator: where it started, where it is. Without enough values, the last one.
function FollowedRow(props: {
	item: FollowedIndicator<Indicator>;
	latest: Entry | null;
}) {
	const colors = useThemeColors();
	const { indicator, start, current, startCount, currentCount, move } =
		props.item;
	const span =
		indicator.cadence === "weekly"
			? "4 dernières semaines"
			: "7 derniers jours";

	return (
		<View className="gap-1 border-t border-border pt-3">
			<IndicatorName indicator={indicator} className="text-base" />
			{start !== null && current !== null ? (
				<View
					className="gap-0.5"
					accessible
					accessibilityLabel={`${averageText(indicator, start)} en moyenne au début, ${averageText(indicator, current)} sur les ${span}`}
				>
					<View className="flex-row flex-wrap items-center gap-2">
						<Text className="text-xl text-muted">
							{averageText(indicator, start)}
						</Text>
						<ArrowRight size={18} color={colors.mutedForeground} />
						<Text
							className={cn(
								"text-2xl font-semibold",
								move === "good" && "text-success-text",
							)}
						>
							{averageText(indicator, current)}
						</Text>
					</View>
					<Text className="text-sm text-muted">
						Moyenne au début ({plural(startCount, "valeur")}), puis sur les{" "}
						{span} ({plural(currentCount, "valeur")})
					</Text>
				</View>
			) : (
				<Text className="text-sm text-muted">
					{props.latest
						? `Dernière valeur : ${displayValue(indicator, props.latest)} · ${plural(startCount, "valeur")} au début, ${currentCount} sur les ${span}`
						: "Rien de noté pour l’instant"}
				</Text>
			)}
		</View>
	);
}

/** The top of Progrès: « Est-ce que ça va mieux ? », in one sentence, and what it is read from */
export function ProgressAnswer(props: {
	followed: FollowedIndicator<Indicator>[];
	entries: Entry[];
	today: string;
	/** A watch rule holds: said here too, so a good answer never hides it */
	isWatching: boolean;
}) {
	const router = useRouter();
	const answer = answerOf(props.followed);
	const text = answerText(answer);

	return (
		<View className="gap-4 rounded-card bg-surface p-5">
			<View className="gap-1">
				<Text className="text-2xl font-semibold" accessibilityRole="header">
					{text.title}
				</Text>
				<Text className="text-base text-muted">{text.detail}</Text>
				{props.isWatching && (
					<Text className="text-base">
						Un point de vigilance est déclenché : vois Aujourd’hui.
					</Text>
				)}
			</View>
			{props.followed.map((item) => (
				<FollowedRow
					key={item.indicator.id}
					item={item}
					latest={latestEntry(props.entries, item.indicator.id, props.today)}
				/>
			))}
			{answer === "nothing" && (
				<Button onPress={() => router.push("/indicators")}>
					<Button.Label>Choisir quoi suivre</Button.Label>
				</Button>
			)}
		</View>
	);
}
