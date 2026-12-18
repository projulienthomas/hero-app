import { Button, Input } from "heroui-native";
import { MenuView } from "@expo/ui/community/menu";
import { ChevronsUpDown } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, useWindowDimensions, View } from "react-native";

import { DayField } from "@/components/day-field";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import type { DayKey } from "@/lib/pathway/model";
import { useThemeColors } from "@/lib/theme";

export type SheetRequest = {
	/** A new key resets the form */
	key: string;
	title: string;
	/** What the user confirms: the criteria as they read, a rule's words */
	summary: string[];
	/** Stages to pick from (id null: the end of the pathway); omitted: the target is fixed */
	choices?: { id: string | null; name: string }[];
	targetId?: string | null;
	/** The day defaults to today and is never before this one */
	minDay: DayKey | null;
	confirmLabel: string;
	/** With choices: the button names the stage picked ("Aller à « Étape 2 »"), so a stray tap that
	 *  changed it shows on the button pressed */
	choiceLabel?: (choice: { id: string | null; name: string }) => string;
	withNote: boolean;
};

export type SheetResult = {
	targetId: string | null;
	day: DayKey;
	note: string | null;
};

const NOTE_MAX = 500;
// The sheet's side padding, around the form
const SHEET_PADDING = 20;
// The menu's id of the end of the pathway (a stage id is a uuid)
const FINISH = "finish";

function SheetForm(props: {
	request: SheetRequest;
	today: DayKey;
	isPending: boolean;
	onConfirm: (result: SheetResult) => void;
}) {
	const colors = useThemeColors();
	const request = props.request;
	const [day, setDay] = useState(
		request.minDay && request.minDay > props.today
			? request.minDay
			: props.today,
	);
	const [note, setNote] = useState("");
	const [targetId, setTargetId] = useState<string | null | undefined>(
		request.choices ? request.targetId : (request.targetId ?? null),
	);
	// Width of the stage row, measured: the menu around it sizes itself to its content. Until measured,
	// the width of a sheet as wide as the window, so the row never shows narrow for a frame.
	const window = useWindowDimensions();
	const [rowWidth, setRowWidth] = useState(window.width - 2 * SHEET_PADDING);
	// A second tap before the button shows it is pending would confirm twice: one confirmation at a time,
	// a new one once the last has failed
	const isConfirming = useRef(false);
	useEffect(() => {
		if (!props.isPending) isConfirming.current = false;
	}, [props.isPending]);
	const picked = request.choices?.find((choice) => choice.id === targetId);
	const confirmLabel =
		picked && request.choiceLabel
			? request.choiceLabel(picked)
			: request.confirmLabel;

	return (
		<View className="gap-5">
			<Text className="text-xl font-semibold">{request.title}</Text>

			{request.summary.length > 0 && (
				<View className="gap-1.5 rounded-xl bg-default p-3">
					{request.summary.map((line, index) => (
						<Text key={index} className="text-sm text-muted">
							{line}
						</Text>
					))}
				</View>
			)}

			<DayField
				label="Date"
				value={day}
				min={request.minDay}
				max={props.today}
				onChange={setDay}
			/>

			{request.choices && (
				// A menu, not a list of rows: a tap that only closes the date's calendar lands beside it
				// and can never pick another stage without a word
				<View
					className="gap-2"
					onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
				>
					<Text className="text-sm font-medium text-muted">Aller à</Text>
					<MenuView
						title="Aller à"
						actions={request.choices.map((choice) => ({
							id: choice.id ?? FINISH,
							title: choice.name,
							state: choice.id === targetId ? "on" : "off",
						}))}
						onPressAction={(event) => {
							const id = event.nativeEvent.event;
							setTargetId(id === FINISH ? null : id);
						}}
					>
						<View
							accessible
							accessibilityRole="button"
							accessibilityLabel={`Aller à : ${picked?.name ?? "choisir une étape"}`}
							// The menu's trigger takes the size of its content: the row spans the sheet
							style={{ width: rowWidth }}
							className="flex-row items-center justify-between gap-2 rounded-xl border border-accent bg-accent-soft px-3 py-3"
						>
							<Text className="flex-1 text-base">
								{picked?.name ?? "Choisir une étape"}
							</Text>
							<ChevronsUpDown size={18} color={colors.brand} />
						</View>
					</MenuView>
				</View>
			)}

			{request.withNote && (
				<Input
					value={note}
					onChangeText={setNote}
					placeholder="Note (facultative)"
					maxLength={NOTE_MAX}
				/>
			)}

			<Button
				onPress={() => {
					if (targetId === undefined || isConfirming.current) return;
					isConfirming.current = true;
					props.onConfirm({
						targetId,
						day,
						note: note.trim() === "" ? null : note.trim(),
					});
				}}
				isDisabled={props.isPending || targetId === undefined}
			>
				{props.isPending && (
					<ActivityIndicator size="small" color={colors.accentForeground} />
				)}
				<Button.Label>{confirmLabel}</Button.Label>
			</Button>
		</View>
	);
}

// The sheet that confirms a dated step: a change of stage (fixed or picked among the stages), or a
// manual criterion. The day is today by default, never in the future nor before `minDay`. Nothing is
// written until "Confirmer".
export function TransitionSheet(props: {
	request: SheetRequest | null;
	today: DayKey;
	isPending: boolean;
	onConfirm: (result: SheetResult) => void;
	onClose: () => void;
}) {
	return (
		<Sheet
			isOpen={props.request !== null}
			onClose={props.onClose}
			contentContainerStyle={{ padding: SHEET_PADDING, paddingBottom: 32 }}
		>
			{props.request && (
				<SheetForm
					key={props.request.key}
					request={props.request}
					today={props.today}
					isPending={props.isPending}
					onConfirm={props.onConfirm}
				/>
			)}
		</Sheet>
	);
}
