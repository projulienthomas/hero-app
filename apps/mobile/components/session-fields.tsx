import { Input, ListGroup, Separator, TextArea } from "heroui-native";
import { ChevronRightIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { DayField } from "@/components/day-field";
import { FormError } from "@/components/form-error";
import { SectionLabel } from "@/components/home-section";
import { Text } from "@/components/ui/text";
import { dayKeyOf } from "@/lib/journal/dates";
import { BODY_WEIGHT_MAX_LENGTH } from "@/lib/logged-sets";
import { useThemeColors } from "@/lib/theme";

// « Détails », under the exercises: the session's day, the body weight, the note, one compact row
// each. The weight and the note open their field on a tap. The day is saved as soon as it is picked,
// the weight and the note when their field is left, each on its own.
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
	const colors = useThemeColors();
	const [isEditingWeight, setIsEditingWeight] = useState(false);
	const [isEditingComment, setIsEditingComment] = useState(false);
	// A weight left with a problem keeps its field open, with the problem under it
	const showWeightField = isEditingWeight || props.bodyWeightError !== null;
	const weight = props.bodyWeight.trim();
	const comment = props.comment.trim();

	return (
		<View className="gap-2">
			<SectionLabel label="Détails" />
			<ListGroup>
				{/* A session is done, not planned: no day after today */}
				<View className="px-2 py-2">
					<DayField
						label="Date"
						value={props.day}
						max={dayKeyOf(new Date())}
						onChange={props.onDayChange}
					/>
				</View>

				<Separator className="mx-4" />
				{showWeightField ? (
					<View className="gap-1 px-4 py-3">
						<Text className="text-sm text-muted">Poids de corps (kg)</Text>
						<Input
							value={props.bodyWeight}
							onChangeText={props.onBodyWeightChange}
							onEndEditing={() => {
								setIsEditingWeight(false);
								props.onBodyWeightDone();
							}}
							isInvalid={props.bodyWeightError !== null}
							maxLength={BODY_WEIGHT_MAX_LENGTH}
							keyboardType="decimal-pad"
							returnKeyType="done"
							placeholder="Non renseigné"
							autoFocus={isEditingWeight}
							accessibilityLabel="Poids de corps en kilos"
						/>
						<FormError message={props.bodyWeightError} />
					</View>
				) : (
					<ListGroup.Item
						onPress={() => setIsEditingWeight(true)}
						accessibilityRole="button"
						accessibilityLabel={`Poids de corps : ${weight ? `${weight} kilos` : "non renseigné"}`}
						accessibilityHint="Modifie le poids de corps"
						className="active:opacity-70"
					>
						<ListGroup.ItemContent>
							<ListGroup.ItemTitle>Poids de corps</ListGroup.ItemTitle>
						</ListGroup.ItemContent>
						<ListGroup.ItemSuffix>
							<View className="flex-row items-center gap-1">
								<Text className="text-base text-muted">
									{weight ? `${weight} kg` : "Non renseigné"}
								</Text>
								<ChevronRightIcon size={18} color={colors.mutedForeground} />
							</View>
						</ListGroup.ItemSuffix>
					</ListGroup.Item>
				)}

				<Separator className="mx-4" />
				{isEditingComment ? (
					<View className="gap-1 px-4 py-3">
						<Text className="text-sm text-muted">Note</Text>
						<TextArea
							value={props.comment}
							onChangeText={props.onCommentChange}
							onEndEditing={() => {
								setIsEditingComment(false);
								props.onCommentDone();
							}}
							// « OK » leaves the field, which saves the note
							returnKeyType="done"
							submitBehavior="blurAndSubmit"
							placeholder={
								props.lastComment
									? `Note précédente : ${props.lastComment}`
									: "Ajouter une note"
							}
							autoFocus
							accessibilityLabel="Note de la séance"
							className="min-h-[80px]"
						/>
					</View>
				) : (
					<ListGroup.Item
						onPress={() => setIsEditingComment(true)}
						accessibilityRole="button"
						accessibilityLabel={comment ? `Note : ${comment}` : "Note"}
						accessibilityHint={
							comment ? "Modifie la note" : "Ajoute une note à la séance"
						}
						className="active:opacity-70"
					>
						<ListGroup.ItemContent>
							<ListGroup.ItemTitle>Note</ListGroup.ItemTitle>
							{comment !== "" && (
								<ListGroup.ItemDescription numberOfLines={2}>
									{comment}
								</ListGroup.ItemDescription>
							)}
						</ListGroup.ItemContent>
						<ListGroup.ItemSuffix>
							<View className="flex-row items-center gap-1">
								{comment === "" && (
									<Text className="text-base text-muted">Ajouter</Text>
								)}
								<ChevronRightIcon size={18} color={colors.mutedForeground} />
							</View>
						</ListGroup.ItemSuffix>
					</ListGroup.Item>
				)}
			</ListGroup>
		</View>
	);
}
