import {
	BottomSheet,
	BottomSheetScrollView,
} from "@expo/ui/community/bottom-sheet";
import { useEffect, useRef } from "react";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import { prescriptionLabels, type Slot } from "@/lib/queries/types";
import { sheetBackgroundStyle, useThemeColors } from "@/lib/theme";

// What the session's program day holds: its movements in order with their sets. A bottom sheet opened
// from the session's title; nothing to edit.
export function SessionDaySheet(props: {
	isOpen: boolean;
	title: string;
	/** null: a free session, outside the program */
	slots: Slot[] | null;
	onClose: () => void;
}) {
	const colors = useThemeColors();
	const sheetRef = useRef<BottomSheet>(null);
	const slots = props.slots ?? [];

	useEffect(() => {
		if (props.isOpen) sheetRef.current?.snapToIndex(0);
		else sheetRef.current?.close();
	}, [props.isOpen]);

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
			>
				<View className="gap-4">
					<Text className="text-xl font-bold">{props.title}</Text>
					{slots.length === 0 && (
						<Text className="text-muted">
							Pas de programme pour cette séance.
						</Text>
					)}
					{slots.map((slot, index) => (
						<View key={slot.id} className="flex-row items-center gap-3">
							<View className="size-6 items-center justify-center rounded-full bg-default">
								<Text className="text-xs font-bold">{index + 1}</Text>
							</View>
							<View className="flex-1">
								<Text>{slot.movement.name}</Text>
								<Text className="text-xs text-muted">
									{prescriptionLabels(slot).join(" / ")}
								</Text>
							</View>
						</View>
					))}
				</View>
			</BottomSheetScrollView>
		</BottomSheet>
	);
}
