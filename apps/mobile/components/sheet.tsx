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
import {
	initialWindowMetrics,
	useSafeAreaInsets,
} from "react-native-safe-area-context";

import { Text } from "@/components/ui/text";
import { sheetBackgroundStyle, useThemeColors } from "@/lib/theme";

const DEFAULT_CONTENT_STYLE: StyleProp<ViewStyle> = {
	padding: 24,
	flexGrow: 1,
};

// What a sheet that fits its content leaves around it besides the safe area: the drag indicator's
// padding that @expo/ui adds on top of the content, and the gap iOS keeps above the tallest sheet.
const FITTED_SHEET_SPACE = 16 + 24;
// A sheet past the room it has opens full height instead
const TALL_SNAP_POINTS = ["100%"];
// The content keeps its own height in a full height sheet: stretched to the sheet, it would keep it there
// once it gets shorter again
const CONTENT_SIZED: ViewStyle = { flexGrow: 0 };

export type SheetProps = {
	/** Presented while true. Every dismissal (swipe down, backdrop, back button) goes through onClose. */
	isOpen: boolean;
	/** Called once the sheet is dismissed, by the user or because isOpen became false */
	onClose: () => void;
	/** Fixed heights ("90%"); omitted, the sheet fits its content */
	snapPoints?: (string | number)[];
	/** The snap point the sheet opens at (default 0) */
	openAt?: number;
	/** False keeps the user from dismissing the sheet (swipe down, backdrop, back button); default true */
	isDismissible?: boolean;
	title?: string;
	contentContainerStyle?: StyleProp<ViewStyle>;
	/** Typed from @expo/ui: it resolves another copy of @types/react than the app */
	children: ComponentProps<typeof BottomSheetScrollView>["children"];
};

type Shown = Pick<SheetProps, "title" | "children">;

// The app's bottom sheet: the native sheet of @expo/ui (SwiftUI on iOS, Material on Android),
// driven by isOpen. The sheet is presented and dismissed through its ref, as the library expects,
// and its own dismissal reports back through onClose so isOpen goes back to false.
export function Sheet(props: SheetProps) {
	const colors = useThemeColors();
	const sheetRef = useRef<BottomSheet>(null);
	const window = useWindowDimensions();
	// The window's insets, not the ones of the screen the sheet is declared in (none at the top of a
	// screen presented as a modal)
	const screenInsets = useSafeAreaInsets();
	const insets = initialWindowMetrics?.insets ?? screenInsets;
	// Content height, as the scroll view reports it
	const [contentHeight, setContentHeight] = useState(0);
	// A sheet that fits its content takes the height of its content, and past the room it has it is cut:
	// nothing would scroll. Such content goes in a full height sheet instead, whose scroll view the
	// sheet bounds itself, whatever the device (an iPad presents a card shorter than the window). The
	// room is estimated on the low side: content just under it goes full height too, nothing is cut.
	const isTall =
		!props.snapPoints &&
		contentHeight >
			window.height - insets.top - insets.bottom - FITTED_SHEET_SPACE;
	const snapPoints = isTall ? TALL_SNAP_POINTS : props.snapPoints;
	// What the sheet shows, kept from its last render open: a screen often empties the sheet as it closes
	// it (its selection back to null), and the sheet would slide down empty, shrunk to its drag indicator.
	// Once the sheet is gone it is dropped, and the next opening starts afresh: scrolled to the top, the
	// content's own state (a search, an expanded row) back to its start. Updated during render, as React
	// recommends for a value derived from previous props: the sheet renders again at once, before its
	// content.
	const [shown, setShown] = useState<Shown | null>(null);
	if (
		props.isOpen &&
		(shown?.children !== props.children || shown?.title !== props.title)
	)
		setShown({ title: props.title, children: props.children });
	const [opening, setOpening] = useState(0);
	const handleClose = () => {
		setShown(null);
		setOpening((count) => count + 1);
		props.onClose();
	};

	// Presents and dismisses the sheet when isOpen changes; a sheet mounted closed has nothing to close
	const wasOpen = useRef(false);
	useEffect(() => {
		if (props.isOpen === wasOpen.current) return;
		wasOpen.current = props.isOpen;
		if (props.isOpen) sheetRef.current?.snapToIndex(props.openAt ?? 0);
		else sheetRef.current?.close();
	}, [props.isOpen]);

	return (
		<BottomSheet
			ref={sheetRef}
			index={-1}
			snapPoints={snapPoints}
			enableDynamicSizing={!snapPoints}
			enablePanDownToClose={props.isDismissible ?? true}
			onClose={handleClose}
			backgroundStyle={sheetBackgroundStyle(colors)}
		>
			<BottomSheetScrollView
				key={opening}
				onContentSizeChange={(_, height) => setContentHeight(height)}
				keyboardShouldPersistTaps="handled"
				automaticallyAdjustKeyboardInsets
				contentContainerStyle={[
					props.contentContainerStyle ?? DEFAULT_CONTENT_STYLE,
					!props.snapPoints && CONTENT_SIZED,
				]}
			>
				{shown?.title && (
					<Text className="mb-4 text-xl font-semibold">{shown.title}</Text>
				)}
				{shown?.children}
			</BottomSheetScrollView>
		</BottomSheet>
	);
}
