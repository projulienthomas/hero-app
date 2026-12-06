import {
	BottomSheet,
	BottomSheetScrollView,
} from "@expo/ui/community/bottom-sheet";
import { useEffect, useRef, type ComponentProps } from "react";
import type { StyleProp, ViewStyle } from "react-native";

import { Text } from "@/components/ui/text";
import { sheetBackgroundStyle, useThemeColors } from "@/lib/theme";

const DEFAULT_CONTENT_STYLE: StyleProp<ViewStyle> = {
	padding: 24,
	flexGrow: 1,
};

export type SheetProps = {
	/** Presented while true. Every dismissal (swipe down, backdrop, back button) goes through onClose. */
	isOpen: boolean;
	/** Called once the sheet is dismissed, by the user or because isOpen became false */
	onClose: () => void;
	/** Fixed heights ("90%"); omitted, the sheet fits its content */
	snapPoints?: (string | number)[];
	/** The snap point the sheet opens at (default 0) */
	openAt?: number;
	title?: string;
	contentContainerStyle?: StyleProp<ViewStyle>;
	/** Typed from @expo/ui: it resolves another copy of @types/react than the app */
	children: ComponentProps<typeof BottomSheetScrollView>["children"];
};

// The app's bottom sheet: the native sheet of @expo/ui (SwiftUI on iOS, Material on Android),
// driven by isOpen. The sheet is presented and dismissed through its ref, as the library expects,
// and its own dismissal reports back through onClose so isOpen goes back to false.
export function Sheet(props: SheetProps) {
	const colors = useThemeColors();
	const sheetRef = useRef<BottomSheet>(null);

	useEffect(() => {
		if (props.isOpen) sheetRef.current?.snapToIndex(props.openAt ?? 0);
		else sheetRef.current?.close();
	}, [props.isOpen]);

	return (
		<BottomSheet
			ref={sheetRef}
			index={-1}
			snapPoints={props.snapPoints}
			enableDynamicSizing={!props.snapPoints}
			enablePanDownToClose
			onClose={props.onClose}
			backgroundStyle={sheetBackgroundStyle(colors)}
		>
			<BottomSheetScrollView
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={
					props.contentContainerStyle ?? DEFAULT_CONTENT_STYLE
				}
			>
				{props.title && (
					<Text className="mb-4 text-xl font-bold">{props.title}</Text>
				)}
				{props.children}
			</BottomSheetScrollView>
		</BottomSheet>
	);
}
