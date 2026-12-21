import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { DayField } from "@/components/day-field";
import { ReferenceChoice } from "@/components/reference-choice";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { dateOfDayKey } from "@/lib/journal/dates";
import type { DayKey } from "@/lib/pathway/model";
import { pathwaySizeText, referenceShift } from "@/lib/pathway/start";
import { useIndicators } from "@/lib/queries/journal";
import { useStartPathway } from "@/lib/queries/pathway-start";
import type { PathwayDetail } from "@/lib/queries/types";

// « Ton programme est prêt »: the one card that starts a pathway, on the home screen, the plan tab and
// the pathway screen. Looking at it writes nothing, and the whole pathway can be read first; the button,
// which names the day, starts the first stage on it: today unless the user changed it. The card is gone on the tap: the pathway is then active.
// Shows nothing for a pathway already started, archived, or without a stage.
export function StartPathway(props: {
	pathway: PathwayDetail;
	/** The user's local day */
	today: DayKey;
	/** On the pathway's own screen: leaves out its name and the link to it */
	hideName?: boolean;
	/** Called on the tap, before the write ends (to go to the home screen, for example) */
	onStarted?: () => void;
}) {
	const router = useRouter();
	const start = useStartPathway();
	// null until the user picks a day: today then stays today, even past midnight
	const [picked, setPicked] = useState<DayKey | null>(null);
	const indicators = useIndicators();
	const [isShifted, setIsShifted] = useState(false);
	const pathway = props.pathway;
	const day = picked ?? props.today;

	if (
		pathway.transitions.length > 0 ||
		pathway.archived_at !== null ||
		pathway.stages.length === 0
	) {
		return null;
	}

	// Offered once the indicators are known: those asked during the period move with it
	const shift = indicators.data
		? referenceShift(pathway, indicators.data, day)
		: null;

	const onStart = () => {
		if (start.isPending) return;
		Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		start.mutate({ pathway, day, shift: isShifted ? shift : null });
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
			{shift && (
				<ReferenceChoice
					shift={shift}
					isShifted={isShifted}
					onChange={setIsShifted}
				/>
			)}
			<Button onPress={onStart} isDisabled={start.isPending}>
				<Button.Label>
					{`Commencer le ${format(dateOfDayKey(day), "d MMMM", { locale: fr })}`}
				</Button.Label>
			</Button>
			{!props.hideName && (
				<Button
					variant="ghost"
					onPress={() => router.push(`/pathway/${pathway.id}`)}
				>
					<Button.Label>Voir tout le programme</Button.Label>
				</Button>
			)}
		</View>
	);
}
