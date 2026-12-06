import {
	BottomSheet,
	BottomSheetScrollView,
} from "@expo/ui/community/bottom-sheet";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
	useWindowDimensions,
	type StyleProp,
	type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/text";
import { sheetBackgroundStyle, useThemeColors } from "@/lib/theme";

const DEFAULT_CONTENT_STYLE: StyleProp<ViewStyle> = {
	padding: 24,
	flexGrow: 1,
};

// What a sheet that fits its content leaves above it: the drag indicator's padding that @expo/ui adds
// on top of the content, and the gap iOS keeps between the tallest sheet and the status bar.
const FITTED_SHEET_TOP_SPACE = 16 + 24;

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
	const window = useWindowDimensions();
	const insets = useSafeAreaInsets();
	const fitsContent = !props.snapPoints;
	// The content as it was while open: a screen often empties the sheet as it closes it (its selection
	// back to null), and the sheet would slide down empty, shrunk to its drag indicator. Closing, the sheet
	// keeps showing what it showed until it is gone.
	const [shownChildren, setShownChildren] = useState(props.children);
	if (props.isOpen && shownChildren !== props.children)
		setShownChildren(props.children);

	useEffect(() => {
		if (props.isOpen) sheetRef.current?.snapToIndex(props.openAt ?? 0);
		else sheetRef.current?.close();
	}, [props.isOpen]);

	return (
		<BottomSheet
			ref={sheetRef}
			index={-1}
			snapPoints={props.snapPoints}
			enableDynamicSizing={fitsContent}
			enablePanDownToClose
			onClose={props.onClose}
			backgroundStyle={sheetBackgroundStyle(colors)}
		>
			{/* A sheet that fits its content takes the height of the scroll view, which is as tall as its
			    content: past the screen, the sheet is cut and nothing scrolls. Capping the scroll view at
			    the room the sheet has keeps the sheet on screen and lets the rest scroll. */}
			<BottomSheetScrollView
				style={
					fitsContent && {
						maxHeight: window.height - insets.top - FITTED_SHEET_TOP_SPACE,
					}
				}
				keyboardShouldPersistTaps="handled"
				automaticallyAdjustKeyboardInsets
				contentContainerStyle={
					props.contentContainerStyle ?? DEFAULT_CONTENT_STYLE
				}
			>
				{props.title && (
					<Text className="mb-4 text-xl font-bold">{props.title}</Text>
				)}
				{props.isOpen ? props.children : shownChildren}
			</BottomSheetScrollView>
		</BottomSheet>
	);
}
