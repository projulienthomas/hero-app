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

// The form that starts a pathway: its day, the reference period when it no longer fits, and the button,
// which names the day. Only on the pathway's own screen, below the whole pathway.
function StartForm(props: { pathway: PathwayDetail; today: DayKey }) {
	const start = useStartPathway();
	// null until the user picks a day: today then stays today, even past midnight
	const [picked, setPicked] = useState<DayKey | null>(null);
	const indicators = useIndicators();
	const [isShifted, setIsShifted] = useState(false);
	const pathway = props.pathway;
	const day = picked ?? props.today;

	// Offered once the indicators are known: those asked during the period move with it
	const shift = indicators.data
		? referenceShift(pathway, indicators.data, day)
		: null;

	const onStart = () => {
		if (start.isPending) return;
		Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		start.mutate({ pathway, day, shift: isShifted ? shift : null });
	};

	return (
		<>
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
		</>
	);
}

// « Ton programme est prêt »: the card of a pathway not started yet. Nothing starts before the whole
// pathway was in view: on the home screen or after an import, the card only leads to the pathway screen;
// there, below the preview, it holds the button that starts. Looking at it writes nothing, and the card
// is gone on the tap: the pathway is then active.
// Shows nothing for a pathway already started, archived, or without a stage.
export function StartPathway(props: {
	pathway: PathwayDetail;
	/** The user's local day */
	today: DayKey;
	/** On the pathway's own screen, under its preview: the form that starts instead of the link to it */
	isOnPathway?: boolean;
}) {
	const router = useRouter();
	const pathway = props.pathway;

	if (
		pathway.transitions.length > 0 ||
		pathway.archived_at !== null ||
		pathway.stages.length === 0
	) {
		return null;
	}

	return (
		<View className="gap-4 rounded-card bg-surface p-4">
			<View className="gap-1">
				<Text className="text-xl font-semibold" accessibilityRole="header">
					Ton programme est prêt
				</Text>
				{!props.isOnPathway && (
					<Text className="text-base">{pathway.name}</Text>
				)}
				<Text className="text-sm text-muted">
					{pathwaySizeText(pathway.stages)}
				</Text>
			</View>
			{props.isOnPathway ? (
				<StartForm pathway={pathway} today={props.today} />
			) : (
				<Button onPress={() => router.push(`/pathway/${pathway.id}`)}>
					<Button.Label>Voir le programme</Button.Label>
				</Button>
			)}
		</View>
	);
}
