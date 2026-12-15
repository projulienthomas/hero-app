import { Button } from "heroui-native";
import {
	Check,
	CircleDashed,
	Hourglass,
	Info,
	ShieldCheck,
	AlertTriangle,
} from "lucide-react-native";
import { View } from "react-native";

import { ProgressRing } from "@/components/progress-ring";
import { Text } from "@/components/ui/text";
import { isDone, type CriterionResult } from "@/lib/pathway/criteria";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

const ICON = 30;

// The state of a criterion at a glance: a check once met, a ring that fills toward it, an hourglass
// while there is not enough data yet (never red), a dashed circle for what the user confirms
function StatusIcon(props: { result: CriterionResult }) {
	const colors = useThemeColors();
	const result = props.result;
	const watch = result.criterion.role === "watch";

	if (watch) {
		if (result.status === "met") {
			return (
				<View
					style={{ width: ICON, height: ICON }}
					className="items-center justify-center rounded-full bg-warning-soft"
				>
					<AlertTriangle size={15} color={colors.warning} />
				</View>
			);
		}
		const Icon = result.status === "note" ? Info : ShieldCheck;
		return (
			<View
				style={{ width: ICON, height: ICON }}
				className="items-center justify-center rounded-full bg-default"
			>
				<Icon size={15} color={colors.mutedForeground} />
			</View>
		);
	}

	if (isDone(result.status)) {
		return (
			<View
				style={{ width: ICON, height: ICON }}
				className="items-center justify-center rounded-full bg-accent"
			>
				<Check size={16} color={colors.accentForeground} strokeWidth={2.5} />
			</View>
		);
	}
	if (result.status === "insufficient_data") {
		return (
			<View
				style={{ width: ICON, height: ICON }}
				className="items-center justify-center rounded-full bg-default"
			>
				<Hourglass size={14} color={colors.mutedForeground} />
			</View>
		);
	}
	if (result.status === "to_confirm") {
		return (
			<View
				style={{ width: ICON, height: ICON }}
				className="items-center justify-center"
			>
				<CircleDashed size={ICON - 2} color={colors.mutedForeground} />
			</View>
		);
	}
	return (
		<ProgressRing value={result.progress ?? 0} size={ICON} strokeWidth={3.5} />
	);
}

/** What a watch rule's state reads like */
function watchText(result: CriterionResult) {
	if (result.status === "met") return `Déclenché · ${result.text}`;
	if (result.status === "note") return "Repère, à garder en tête";
	if (result.status === "insufficient_data") return result.text;
	return `Rien à signaler · ${result.text}`;
}

// One criterion or watch rule of a stage: its rule in the user's terms, what the evaluation counts
// and a thin bar toward it. A stage that is not current shows its rules only. A manual criterion is
// confirmed or cancelled by the user, never by the app.
export function CriterionRow(props: {
	result: CriterionResult;
	/** false: the stage is not current, only the rule is shown */
	evaluated: boolean;
	onConfirm?: () => void;
	onCancelConfirm?: () => void;
	isPending?: boolean;
}) {
	const colors = useThemeColors();
	const result = props.result;
	const criterion = result.criterion;
	const watch = criterion.role === "watch";
	const manualAdvance = criterion.kind === "manual" && !watch;
	const showBar =
		props.evaluated &&
		!watch &&
		result.progress !== null &&
		!isDone(result.status) &&
		result.status !== "to_confirm";

	return (
		<View className="flex-row gap-3 py-3">
			{props.evaluated ? (
				<StatusIcon result={result} />
			) : (
				<View
					style={{ width: ICON, height: ICON }}
					className="items-center justify-center"
				>
					<View className="h-2 w-2 rounded-full bg-border" />
				</View>
			)}
			<View className="flex-1 gap-1">
				<Text
					className={cn(
						"text-base",
						manualAdvance ? "font-medium" : "font-normal",
					)}
				>
					{result.rule}
				</Text>
				{watch && criterion.kind !== "manual" && criterion.label && (
					<Text className="text-sm italic text-muted">
						« {criterion.label} »
					</Text>
				)}
				{props.evaluated && (
					<Text
						className={cn(
							"text-sm",
							watch && result.status === "met"
								? "font-medium text-warning-text"
								: isDone(result.status)
									? "text-accent"
									: "text-muted",
						)}
					>
						{watch ? watchText(result) : result.text}
					</Text>
				)}
				{showBar && (
					<View className="mt-1 h-1.5 overflow-hidden rounded-full bg-default">
						<View
							className="h-full rounded-full bg-accent"
							style={{ width: `${Math.round((result.progress ?? 0) * 100)}%` }}
						/>
					</View>
				)}
				{props.evaluated && manualAdvance && (
					<View className="mt-1 flex-row">
						{result.status === "to_confirm" && props.onConfirm ? (
							<Button
								size="sm"
								variant="secondary"
								onPress={props.onConfirm}
								isDisabled={props.isPending}
							>
								<Check size={14} color={colors.foreground} />
								<Button.Label>Confirmer</Button.Label>
							</Button>
						) : result.status === "confirmed" && props.onCancelConfirm ? (
							<Button
								size="sm"
								variant="ghost"
								onPress={props.onCancelConfirm}
								isDisabled={props.isPending}
							>
								<Button.Label>Annuler la confirmation</Button.Label>
							</Button>
						) : null}
					</View>
				)}
			</View>
		</View>
	);
}
