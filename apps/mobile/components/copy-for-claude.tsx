import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { Check, ClipboardCopy } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Chip } from "@/components/chip";
import { Text } from "@/components/ui/text";
import { copyText } from "@/lib/clipboard";
import { errorMessage } from "@/lib/errors";
import {
	SUMMARY_WINDOWS,
	weeklySummary,
	type SummaryWindow,
} from "@/lib/export/weekly-summary";
import { dayKeyOf } from "@/lib/journal/dates";
import { useExportRows } from "@/lib/queries/export";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// How long the button says « Copié » before it can copy again
const COPIED_MS = 2500;

// « Copier pour Claude »: the last 7, 14 or 28 days as a short Markdown text in the clipboard, to paste
// as is into a conversation (lib/export/weekly-summary.ts). Reads the account when tapped, like the
// export. On the export screen, at the foot of the home screen and of a pathway.
export function CopyForClaude(props: { className?: string }) {
	const colors = useThemeColors();
	const exportRows = useExportRows();
	const [window, setWindow] = useState<SummaryWindow>(7);
	const [state, setState] = useState<"idle" | "busy" | "copied" | "shared">(
		"idle",
	);
	const [failure, setFailure] = useState<string | null>(null);

	const copy = async () => {
		if (state === "busy") return;
		setState("busy");
		setFailure(null);
		try {
			const rows = await exportRows.mutateAsync("all");
			const text = weeklySummary({
				...rows,
				today: dayKeyOf(new Date()),
				window,
			});
			const result = await copyText(text);
			if (result === "copied") {
				Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
			}
			setState(result);
		} catch (error) {
			setState("idle");
			setFailure(errorMessage(error, "Impossible de préparer le bilan."));
		}
	};

	useEffect(() => {
		if (state !== "copied" && state !== "shared") return;
		const timer = setTimeout(() => setState("idle"), COPIED_MS);
		return () => clearTimeout(timer);
	}, [state]);

	return (
		<View className={cn("gap-3 rounded-card bg-surface p-4", props.className)}>
			<View className="flex-row items-center gap-3">
				<ClipboardCopy size={22} strokeWidth={1.5} color={colors.foreground} />
				<Text className="flex-1 text-base font-semibold">
					Copier pour Claude
				</Text>
			</View>
			<Text className="text-sm text-muted">
				Un bilan court de ton parcours, de ton journal et de tes séances, à
				coller tel quel dans une conversation.
			</Text>
			<View className="flex-row gap-2" accessibilityRole="radiogroup">
				{SUMMARY_WINDOWS.map((days) => (
					<Chip
						key={days}
						label={`${days} jours`}
						accessibilityLabel={`Les ${days} derniers jours`}
						isSelected={window === days}
						onPress={() => setWindow(days)}
						className="flex-1"
					/>
				))}
			</View>
			<Button
				variant={state === "copied" ? "secondary" : "primary"}
				onPress={copy}
				isDisabled={state === "busy"}
				accessibilityLabel={
					state === "copied"
						? "Bilan copié"
						: `Copier le bilan des ${window} derniers jours`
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
					<Button.Label>Copier le bilan</Button.Label>
				)}
			</Button>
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
