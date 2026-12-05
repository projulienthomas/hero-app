import {
	BottomSheet,
	BottomSheetScrollView,
} from "@expo/ui/community/bottom-sheet";
import { Button, Input } from "heroui-native";
import { Check } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { DayField } from "@/components/day-field";
import { Text } from "@/components/ui/text";
import type { DayKey } from "@/lib/pathway/model";
import { sheetBackgroundStyle, useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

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
	withNote: boolean;
};

export type SheetResult = {
	targetId: string | null;
	day: DayKey;
	note: string | null;
};

const NOTE_MAX = 500;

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

	return (
		<View className="gap-5">
			<Text className="text-xl font-bold">{request.title}</Text>

			{request.summary.length > 0 && (
				<View className="gap-1.5 rounded-xl bg-default p-3">
					{request.summary.map((line, index) => (
						<Text key={index} className="text-sm text-muted">
							{line}
						</Text>
					))}
				</View>
			)}

			{request.choices && (
				<View className="gap-2">
					<Text className="text-sm font-medium text-muted">Aller à</Text>
					{request.choices.map((choice) => {
						const selected = targetId === choice.id;
						return (
							<Pressable
								key={choice.id ?? "finish"}
								onPress={() => setTargetId(choice.id)}
								accessibilityRole="radio"
								accessibilityState={{ selected }}
								className={cn(
									"flex-row items-center justify-between rounded-xl border px-3 py-3",
									selected ? "border-accent bg-accent-soft" : "border-border",
								)}
							>
								<Text className="text-base">{choice.name}</Text>
								{selected && (
									<Check size={18} color={colors.brand} strokeWidth={2.5} />
								)}
							</Pressable>
						);
					})}
				</View>
			)}

			<DayField
				label="Date"
				value={day}
				min={request.minDay}
				max={props.today}
				onChange={setDay}
			/>

			{request.withNote && (
				<Input
					value={note}
					onChangeText={setNote}
					placeholder="Note (facultative)"
					maxLength={NOTE_MAX}
				/>
			)}

			<Button
				onPress={() =>
					targetId !== undefined &&
					props.onConfirm({
						targetId,
						day,
						note: note.trim() === "" ? null : note.trim(),
					})
				}
				isDisabled={props.isPending || targetId === undefined}
			>
				{props.isPending && (
					<ActivityIndicator size="small" color={colors.accentForeground} />
				)}
				<Button.Label>{request.confirmLabel}</Button.Label>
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
	const colors = useThemeColors();
	const sheetRef = useRef<BottomSheet>(null);
	const key = props.request?.key ?? null;

	useEffect(() => {
		if (key === null) sheetRef.current?.close();
		else sheetRef.current?.snapToIndex(0);
	}, [key]);

	return (
		<BottomSheet
			ref={sheetRef}
			index={-1}
			enableDynamicSizing={true}
			enablePanDownToClose={true}
			onClose={props.onClose}
			backgroundStyle={sheetBackgroundStyle(colors)}
			handleIndicatorStyle={{ backgroundColor: colors.mutedForeground }}
		>
			<BottomSheetScrollView
				contentContainerStyle={{ padding: 20, paddingBottom: 32 }}
				keyboardShouldPersistTaps="handled"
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
			</BottomSheetScrollView>
		</BottomSheet>
	);
}
