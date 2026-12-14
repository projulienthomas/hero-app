import { View } from "react-native";

import { NoteText } from "@/components/note-text";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import { cueSections } from "@/lib/program/cues";

/** What the sheet reads of a slot */
export type CuesSlot = {
	cues: unknown;
	note: string | null;
	/** The slot's dose, shown under the title */
	dose?: string | null;
};

// The « Consignes » of a slot, part by part (position, exécution, à sentir, erreurs, critère d'arrêt,
// progression), then its note: the user's own words, shown as written
export function CuesSheet(props: {
	title: string;
	slot: CuesSlot | null;
	onClose: () => void;
}) {
	const sections = props.slot
		? cueSections(props.slot.cues, props.slot.note)
		: [];
	return (
		<Sheet
			isOpen={props.slot !== null}
			onClose={props.onClose}
			title={props.title}
		>
			<View className="gap-4">
				{props.slot?.dose ? (
					<Text className="text-muted">{props.slot.dose}</Text>
				) : null}
				{sections.length === 0 ? (
					<Text className="text-muted">Pas de consigne pour cet exercice.</Text>
				) : (
					sections.map((section) => (
						<View key={section.key} className="gap-1">
							<Text className="text-sm font-semibold uppercase text-muted">
								{section.label}
							</Text>
							<NoteText text={section.text} />
						</View>
					))
				)}
			</View>
		</Sheet>
	);
}
