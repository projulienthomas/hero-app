import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { AlertTriangle, ChevronRight } from "lucide-react-native";
import { useEffect } from "react";
import { Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { WatchAlert } from "@/lib/journal/use-watch-alerts";
import { useThemeColors } from "@/lib/theme";

/**
 * A rule that has just started to hold, in place of the next question: its whole text, and nothing goes
 * on until the user says they read it.
 */
export function JournalAlert(props: { alert: WatchAlert; onRead: () => void }) {
	const router = useRouter();
	const colors = useThemeColors();

	useEffect(() => {
		Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
	}, []);

	return (
		<View className="gap-5 rounded-card bg-surface p-5">
			<View className="gap-3" accessible accessibilityRole="alert">
				<View className="flex-row items-center gap-2">
					<AlertTriangle size={20} color={colors.warningText} />
					<Text className="text-base font-semibold text-warning-text">
						Point de vigilance
					</Text>
				</View>
				<Text className="text-lg">{props.alert.text}</Text>
			</View>
			<View className="gap-2">
				<Button onPress={props.onRead}>
					<Button.Label>J’ai lu, continuer</Button.Label>
				</Button>
				<Button
					variant="ghost"
					onPress={() =>
						router.push({
							pathname: "/stage/[id]",
							params: { id: props.alert.stageId },
						})
					}
				>
					<Button.Label>Voir la règle</Button.Label>
				</Button>
			</View>
		</View>
	);
}

/** The rules that still hold, whole, in the user's words; each opens its stage */
export function JournalAlertList(props: { alerts: WatchAlert[] }) {
	const router = useRouter();
	const colors = useThemeColors();
	if (props.alerts.length === 0) return null;
	return (
		<View className="gap-2">
			{props.alerts.map((alert) => (
				<Pressable
					key={alert.id}
					onPress={() =>
						router.push({
							pathname: "/stage/[id]",
							params: { id: alert.stageId },
						})
					}
					accessibilityRole="button"
					accessibilityLabel={`Point de vigilance : ${alert.text}`}
					className="min-h-14 flex-row items-center gap-3 rounded-card bg-warning-soft p-4 active:opacity-70"
				>
					<AlertTriangle size={18} color={colors.warningText} />
					<Text className="flex-1 text-sm font-medium">{alert.text}</Text>
					<ChevronRight size={16} color={colors.mutedForeground} />
				</Pressable>
			))}
		</View>
	);
}
