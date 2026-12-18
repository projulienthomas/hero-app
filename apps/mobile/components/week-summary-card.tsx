import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { Check, ChevronLeft, ChevronRight, Share2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Share, View } from "react-native";

import { Text } from "@/components/ui/text";
import { copyText } from "@/lib/clipboard";
import { errorMessage } from "@/lib/errors";
import {
	WEEKS_BACK_MAX,
	weekLabel,
	weekRange,
	weekSummaryText,
} from "@/lib/export/week-summary";
import { periodText } from "@/lib/export/weekly-summary";
import { dayKeyOf } from "@/lib/journal/dates";
import { useExportRows } from "@/lib/queries/export";
import { useThemeColors } from "@/lib/theme";

// How long the button says « Copié » before it can copy again
const COPIED_MS = 2500;

// « Résumé de la semaine »: seven days as plain text (lib/export/week-summary.ts), copied or shared
// through the system's share sheet. The last 7 days by default, the weeks before with the arrows.
// Reads the account when tapped, like the export. In the Progrès tab's « Synthèse ».
export function WeekSummaryCard() {
	const colors = useThemeColors();
	const exportRows = useExportRows();
	const [weeksBack, setWeeksBack] = useState(0);
	const [state, setState] = useState<"idle" | "busy" | "copied">("idle");
	const [failure, setFailure] = useState<string | null>(null);

	const today = dayKeyOf(new Date());
	const week = weekRange(today, weeksBack);
	const label =
		weeksBack === 0 ? "7 derniers jours" : weekLabel(week.from, week.to);

	const buildText = async () => {
		const rows = await exportRows.mutateAsync("all");
		return weekSummaryText({ ...rows, weekEnd: week.to });
	};

	const run = async (action: "copy" | "share") => {
		if (state === "busy") return;
		setState("busy");
		setFailure(null);
		try {
			const text = await buildText();
			if (action === "share") {
				setState("idle");
				await Share.share({ message: text });
				return;
			}
			const result = await copyText(text);
			if (result === "copied") {
				Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
			}
			setState(result === "copied" ? "copied" : "idle");
		} catch (error) {
			setState("idle");
			setFailure(errorMessage(error, "Impossible de préparer le résumé."));
		}
	};

	const goToWeek = (next: number) => {
		setWeeksBack(next);
		setState("idle");
		setFailure(null);
	};

	useEffect(() => {
		if (state !== "copied") return;
		const timer = setTimeout(() => setState("idle"), COPIED_MS);
		return () => clearTimeout(timer);
	}, [state]);

	const isOldest = weeksBack >= WEEKS_BACK_MAX;
	const isLatest = weeksBack === 0;

	return (
		<View className="gap-3 rounded-card bg-surface p-4">
			<Text className="text-sm text-muted">
				Ta semaine en texte (parcours, journal, séances) à copier ou partager,
				avec une ligne « Remarques » à compléter.
			</Text>
			<View className="flex-row items-center justify-between">
				<Pressable
					onPress={() => goToWeek(weeksBack + 1)}
					disabled={isOldest}
					accessibilityRole="button"
					accessibilityLabel="Semaine précédente"
					accessibilityState={{ disabled: isOldest }}
					hitSlop={8}
					className="p-2"
				>
					<ChevronLeft
						size={22}
						color={isOldest ? colors.mutedForeground : colors.foreground}
					/>
				</Pressable>
				<Text
					className="text-base font-semibold"
					accessibilityLabel={`Du ${periodText(week.from, week.to)}`}
				>
					{label}
				</Text>
				<Pressable
					onPress={() => goToWeek(weeksBack - 1)}
					disabled={isLatest}
					accessibilityRole="button"
					accessibilityLabel="Semaine suivante"
					accessibilityState={{ disabled: isLatest }}
					hitSlop={8}
					className="p-2"
				>
					<ChevronRight
						size={22}
						color={isLatest ? colors.mutedForeground : colors.foreground}
					/>
				</Pressable>
			</View>
			<View className="flex-row gap-2">
				<Button
					className="flex-1"
					variant={state === "copied" ? "secondary" : "primary"}
					onPress={() => run("copy")}
					isDisabled={state === "busy"}
					accessibilityLabel={
						state === "copied" ? "Résumé copié" : "Copier le résumé"
					}
				>
					{state === "busy" ? (
						<ActivityIndicator size="small" color={colors.accentForeground} />
					) : state === "copied" ? (
						<>
							<Check size={16} color={colors.foreground} />
							<Button.Label>Copié</Button.Label>
						</>
					) : (
						<Button.Label>Copier</Button.Label>
					)}
				</Button>
				<Button
					className="flex-1"
					variant="secondary"
					onPress={() => run("share")}
					isDisabled={state === "busy"}
					accessibilityLabel="Partager le résumé"
				>
					<Share2 size={16} color={colors.foreground} />
					<Button.Label>Partager</Button.Label>
				</Button>
			</View>
			{failure && (
				<Text
					className="text-center text-sm text-danger"
					accessibilityRole="alert"
				>
					{failure}
				</Text>
			)}
		</View>
	);
}
