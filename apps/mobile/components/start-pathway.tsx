import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";

import { DayField } from "@/components/day-field";
import { Text } from "@/components/ui/text";
import type { DayKey } from "@/lib/pathway/model";
import { pathwaySizeText } from "@/lib/pathway/start";
import { useStartPathway } from "@/lib/queries/pathway-start";
import type { PathwayDetail } from "@/lib/queries/types";

// « Ton programme est prêt »: the one card that starts a pathway, on the home screen, the plan tab and
// the pathway screen. Looking at it writes nothing; « Commencer » starts the first stage on the day
// shown, today unless the user changed it. The card is gone on the tap: the pathway is then active.
// Shows nothing for a pathway already started, archived, or without a stage.
export function StartPathway(props: {
	pathway: PathwayDetail;
	/** The user's local day */
	today: DayKey;
	/** Leaves the name out, on a screen already titled with it */
	hideName?: boolean;
	/** Called on the tap, before the write ends (to go to the home screen, for example) */
	onStarted?: () => void;
}) {
	const start = useStartPathway();
	// null until the user picks a day: today then stays today, even past midnight
	const [picked, setPicked] = useState<DayKey | null>(null);
	const pathway = props.pathway;
	const day = picked ?? props.today;

	if (
		pathway.transitions.length > 0 ||
		pathway.archived_at !== null ||
		pathway.stages.length === 0
	) {
		return null;
	}

	const onStart = () => {
		if (start.isPending) return;
		Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		start.mutate({ pathway, day });
		props.onStarted?.();
	};

	return (
		<View className="gap-4 rounded-card bg-surface p-4">
			<View className="gap-1">
				<Text className="text-xl font-semibold" accessibilityRole="header">
					Ton programme est prêt
				</Text>
				{!props.hideName && <Text className="text-base">{pathway.name}</Text>}
				<Text className="text-sm text-muted">
					{pathwaySizeText(pathway.stages)}
				</Text>
			</View>
			<DayField
				label="Début"
				value={day}
				max={props.today}
				onChange={setPicked}
			/>
			<Button
				onPress={onStart}
				isDisabled={start.isPending}
				accessibilityLabel={`Commencer « ${pathway.name} »`}
			>
				<Button.Label>Commencer</Button.Label>
			</Button>
		</View>
	);
}
