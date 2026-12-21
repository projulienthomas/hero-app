import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Alert, View } from "react-native";

import { DayField } from "@/components/day-field";
import { StartDates } from "@/components/pathway-preview";
import { ReferenceChoice } from "@/components/reference-choice";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { DayKey } from "@/lib/pathway/model";
import {
	movableStart,
	referenceShift,
	resetMessage,
	stageWord,
} from "@/lib/pathway/start";
import { useIndicators } from "@/lib/queries/journal";
import { useMoveStart, useResetPathway } from "@/lib/queries/pathway-start";
import type { PathwayDetail } from "@/lib/queries/types";

function StartForm(props: {
	pathway: PathwayDetail;
	today: DayKey;
	onClose: () => void;
}) {
	const moveStart = useMoveStart();
	const reset = useResetPathway();
	const pathway = props.pathway;
	const start = movableStart(pathway.transitions);
	const [day, setDay] = useState<DayKey>(start?.effective_on ?? props.today);
	const indicators = useIndicators();
	const [isShifted, setIsShifted] = useState(false);
	const shift = indicators.data
		? referenceShift(pathway, indicators.data, day)
		: null;
	const isUnchanged =
		day === start?.effective_on && !(isShifted && shift !== null);
	const word = stageWord(pathway.stages);

	const save = () => {
		if (!start) return;
		Haptics.selectionAsync();
		moveStart.mutate({
			pathwayId: pathway.id,
			transitionId: start.id,
			day,
			shift: isShifted ? shift : null,
		});
		props.onClose();
	};

	const confirmReset = () =>
		Alert.alert(
			"Remettre au départ ?",
			resetMessage(
				pathway.stages,
				pathway.reminders.some((reminder) => reminder.done_on !== null),
			),
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Remettre au départ",
					style: "destructive",
					onPress: () => {
						reset.mutate(pathway);
						props.onClose();
					},
				},
			],
		);

	return (
		<View className="gap-4">
			{start ? (
				<>
					<DayField
						label="Début"
						value={day}
						max={props.today}
						onChange={setDay}
					/>
					{shift && (
						<ReferenceChoice
							shift={shift}
							isShifted={isShifted}
							onChange={setIsShifted}
						/>
					)}
					<StartDates
						pathway={pathway}
						day={day}
						hideReference={shift !== null}
					/>
					<Button onPress={save} isDisabled={isUnchanged}>
						<Button.Label>Enregistrer</Button.Label>
					</Button>
				</>
			) : (
				<Text className="text-base text-muted">
					{`La date de départ ne peut plus changer seule : une autre ${word} a déjà commencé. Annule d’abord ce passage, ou remets le programme au départ.`}
				</Text>
			)}
			<Button variant="danger-soft" onPress={confirmReset}>
				<Button.Label>Remettre au départ</Button.Label>
			</Button>
			<Text className="text-center text-sm text-muted">
				Ton journal et tes séances sont gardés.
			</Text>
		</View>
	);
}

// A start made by mistake, corrected: its date, or the whole pathway put back to « pas commencé ».
// Opened from the start date on the pathway screen. The database refuses a start later than another
// change of stage, so the date alone only moves while the pathway is on the stage it started with.
export function StartSheet(props: {
	pathway: PathwayDetail;
	isOpen: boolean;
	today: DayKey;
	onClose: () => void;
}) {
	return (
		<Sheet isOpen={props.isOpen} onClose={props.onClose} title="Départ">
			<StartForm
				pathway={props.pathway}
				today={props.today}
				onClose={props.onClose}
			/>
		</Sheet>
	);
}
