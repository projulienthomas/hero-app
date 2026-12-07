import { Input, TextArea } from "heroui-native";
import { View } from "react-native";

import { DayField } from "@/components/day-field";
import { FormError } from "@/components/form-error";
import { Text } from "@/components/ui/text";
import { dayKeyOf } from "@/lib/journal/dates";
import { BODY_WEIGHT_MAX_LENGTH } from "@/lib/logged-sets";

// The session's own fields, edited in place: its day, the body weight, the note. The day is saved
// as soon as it is picked, the weight and the note when their field is left, each on its own.
export function SessionFields(props: {
	/** The session's day, 'yyyy-MM-dd' */
	day: string;
	bodyWeight: string;
	/** Why the weight typed is not saved (lib/logged-sets.ts bodyWeightProblem) */
	bodyWeightError: string | null;
	comment: string;
	/** The last session's note, shown while this one has none */
	lastComment: string | null;
	onDayChange: (day: string) => void;
	onBodyWeightChange: (value: string) => void;
	onBodyWeightDone: () => void;
	onCommentChange: (value: string) => void;
	onCommentDone: () => void;
}) {
	return (
		<View className="mb-6 gap-3">
			{/* A session is done, not planned: no day after today */}
			<DayField
				label="Date"
				value={props.day}
				max={dayKeyOf(new Date())}
				onChange={props.onDayChange}
			/>

			<View>
				<Text className="mb-1 text-sm text-muted">Poids de corps (kg)</Text>
				<Input
					value={props.bodyWeight}
					onChangeText={props.onBodyWeightChange}
					onEndEditing={props.onBodyWeightDone}
					isInvalid={props.bodyWeightError !== null}
					maxLength={BODY_WEIGHT_MAX_LENGTH}
					keyboardType="decimal-pad"
					returnKeyType="done"
					placeholder="0"
					accessibilityLabel="Poids de corps en kilos"
				/>
				<FormError message={props.bodyWeightError} />
			</View>

			<View>
				<Text className="mb-1 text-sm text-muted">Note</Text>
				<TextArea
					value={props.comment}
					onChangeText={props.onCommentChange}
					onEndEditing={props.onCommentDone}
					// Nothing else closes the keyboard since the save button went: « OK » leaves the
					// field, which saves the note
					returnKeyType="done"
					submitBehavior="blurAndSubmit"
					placeholder={
						props.lastComment
							? `Note précédente : ${props.lastComment}`
							: "Ajouter une note"
					}
					accessibilityLabel="Note de la séance"
					className="min-h-[80px]"
				/>
			</View>
		</View>
	);
}
