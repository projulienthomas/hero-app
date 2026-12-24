import { useNavigation, useScrollToTop } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Skeleton } from "heroui-native";
import { useRef, useState } from "react";
import {
	KeyboardAvoidingView,
	Platform,
	ScrollView,
	View,
	type ScrollViewInstance,
	type ScrollViewProps,
	type ViewInstance,
	type ViewProps,
} from "react-native";
import { useSafeAreaInsets, type Edge } from "react-native-safe-area-context";

import type { FormScroll } from "@/components/form-screen";
import { useTimerPillRoom } from "@/components/timer-pill";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/**
 * The content column of a screen: the full width on a phone, at most 672 pt and centred on an iPad or
 * in a wide window. For the content container of a list (SectionList, LegendList) that cannot use
 * Screen's scroll view.
 */
export const SCREEN_CONTENT = "w-full max-w-2xl self-center";

/**
 * A screen's background: "default", the background the cards stand out on; "plain", a lighter one
 * (the same in dark mode) for the rare screens without cards, sign-in and sign-up. Full class names,
 * so Uniwind finds them.
 */
const BACKGROUND = {
	default: "bg-background",
	plain: "bg-background-plain",
} as const;

type MessageAction = { label: string; onPress: () => void };
// The React types React Native is built with
type Node = ViewProps["children"];

/**
 * What a screen shows while it loads: the shape of its first cards rather than a spinner, so opening a
 * screen feels immediate. HeroUI's pulse stops with « Réduire les animations ».
 */
export function ScreenLoading(props: { className?: string }) {
	return (
		<View
			className={cn("flex-1 bg-background p-5", props.className)}
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel="Chargement"
		>
			<View className={cn(SCREEN_CONTENT, "gap-4")}>
				<Skeleton variant="pulse" className="h-5 w-2/5 rounded-lg bg-default" />
				<Skeleton variant="pulse" className="h-36 rounded-card bg-surface" />
				<Skeleton variant="pulse" className="h-24 rounded-card bg-surface" />
				<Skeleton variant="pulse" className="h-24 rounded-card bg-surface" />
			</View>
		</View>
	);
}

/** A sentence centred in what is left of the screen, with an optional button under it */
export function ScreenMessage(props: {
	message: string;
	action?: MessageAction;
	/** The message reports a failure: read out by VoiceOver as soon as it shows */
	isAlert?: boolean;
	className?: string;
}) {
	return (
		<View
			className={cn(
				"flex-1 items-center justify-center gap-4 bg-background p-6",
				props.className,
			)}
		>
			<Text
				className="text-center text-muted"
				accessibilityRole={props.isAlert ? "alert" : undefined}
			>
				{props.message}
			</Text>
			{props.action && (
				<Button variant="secondary" onPress={props.action.onPress}>
					<Button.Label>{props.action.label}</Button.Label>
				</Button>
			)}
		</View>
	);
}

/**
 * What a screen shows instead of its content, in this order: the shape of a loading screen, the message of a
 * failed load (with « Réessayer » when onRetry is given), the message of an empty screen.
 */
export type ScreenState = {
	isLoading?: boolean;
	/** The sentence of a failed load (errorMessage), or nothing when the load did not fail */
	error?: string | null | false;
	onRetry?: () => void;
	empty?: { message: string; action?: MessageAction } | null | false;
};

function stateContent(state: ScreenState | undefined) {
	if (!state) return null;
	if (state.isLoading) return <ScreenLoading />;
	if (state.error) {
		return (
			<ScreenMessage
				message={state.error}
				isAlert
				action={
					state.onRetry
						? { label: "Réessayer", onPress: state.onRetry }
						: undefined
				}
			/>
		);
	}
	if (state.empty) {
		return (
			<ScreenMessage
				message={state.empty.message}
				action={state.empty.action}
			/>
		);
	}
	return null;
}

type Navigation = {
	getState: () => { type?: string } | undefined;
	getParent: () => Navigation | undefined;
};

// Whether a screen is shown in a tab, or in a stack inside a tab
function isInTab(navigation: Navigation) {
	for (
		let current: Navigation | undefined = navigation;
		current;
		current = current.getParent()
	) {
		if (current.getState()?.type === "tab") return true;
	}
	return false;
}

/**
 * A screen of the app under its navigation header: the background, a scroll view (or a plain view when
 * a list brings its own scrolling), the keyboard avoided from where the screen starts (under its header,
 * or lower in a modal sheet), the content kept to a readable width, room for the home indicator, and
 * the loading, error and empty states in place of the content.
 *
 * On iOS the scroll view adjusts its insets to the safe area and to a transparent header by itself
 * (contentInsetAdjustmentBehavior "automatic"), so `edges` only pads a plain view, and the scroll view
 * on Android. In a tab on Android, the tab bar's own safe area view already leaves room for the
 * navigation bar: the bottom edge is dropped there (on iOS each tab's safe area includes its tab bar).
 * Without a header shown, the header height is 0.
 */
export function Screen(props: {
	children?: Node;
	/** Default true: a ScrollView. false: a View, for a list that scrolls by itself */
	scroll?: boolean;
	/** From useFormScroll, to reveal a field. Implies keyboard */
	form?: FormScroll;
	/** Moves the content above the keyboard */
	keyboard?: boolean;
	/** Safe area edges to leave room for. Default: the bottom */
	edges?: Edge[];
	/** "default" (default), or "plain" for a screen without cards (sign-in, sign-up) */
	background?: keyof typeof BACKGROUND;
	/** "content" (default): at most max-w-2xl, centred. "full": charts, grids */
	width?: "content" | "full";
	refreshControl?: ScrollViewProps["refreshControl"];
	contentContainerClassName?: string;
	/** Fixed above the scrolling part, full width (a day navigation bar) */
	header?: Node;
	backdrop?: Node;
	/** Fixed after the scrolling part, inside the keyboard area (a button laid over the content) */
	footer?: Node;
	/**
	 * On iOS, the footer stays at the bottom of the screen, under the keyboard, and the scroll view
	 * brings the focused field above the keyboard, as without a footer: for a footer that would
	 * otherwise rise over the fields
	 */
	footerUnderKeyboard?: boolean;
	state?: ScreenState;
}) {
	const headerHeight = useHeaderHeight();
	const insets = useSafeAreaInsets();
	const navigation = useNavigation();
	const pillRoom = useTimerPillRoom();
	// Where the screen starts in the window: under the header, and lower still in a modal sheet. The
	// keyboard is avoided from there; the header height alone leaves a sheet's bottom under it.
	const [windowTop, setWindowTop] = useState<number | null>(null);
	const keyboardAreaRef = useRef<ViewInstance>(null);
	const ownScrollRef = useRef<ScrollViewInstance>(null);
	const scrollRef = props.form?.scrollRef ?? ownScrollRef;

	// A second tap on the tab of a screen scrolls it back to the top. The tab bar's own scroll to top
	// only looks for a scroll view along the first children of the screen, and never finds this one.
	useScrollToTop(scrollRef);

	const scroll = props.scroll ?? true;
	const inAndroidTab = Platform.OS === "android" && isInTab(navigation);
	const edges = (props.edges ?? ["bottom"]).filter(
		(edge) => edge !== "bottom" || !inAndroidTab,
	);
	const keyboard = props.keyboard || props.form !== undefined;
	// On iOS a scroll view without a footer leaves room for the keyboard itself and brings the
	// focused field above it, which a smaller frame does not do; a footer that rises with the keyboard
	// needs the frame to shrink.
	const scrollAvoidsKeyboard =
		keyboard &&
		scroll &&
		(!props.footer || props.footerUnderKeyboard === true) &&
		Platform.OS === "ios";
	const column = props.width === "full" ? "w-full" : SCREEN_CONTENT;
	const background = BACKGROUND[props.background ?? "default"];
	const replaced = stateContent(props.state);

	let body: Node;
	if (scroll) {
		// iOS pads the scroll view for the home indicator itself
		const bottomInset =
			Platform.OS !== "ios" && edges.includes("bottom") ? insets.bottom : 0;
		body = (
			<ScrollView
				ref={scrollRef}
				innerViewRef={props.form?.contentRef}
				className="flex-1"
				contentContainerClassName={
					replaced
						? "flex-grow"
						: cn("p-5", column, props.contentContainerClassName)
				}
				contentInsetAdjustmentBehavior="automatic"
				automaticallyAdjustKeyboardInsets={scrollAvoidsKeyboard}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
				refreshControl={props.refreshControl}
			>
				{replaced ?? (
					<>
						{props.children}
						{/* Room for the home indicator on Android, and for the timer's pill while it shows */}
						<View style={{ height: bottomInset + 16 + pillRoom }} />
					</>
				)}
			</ScrollView>
		);
	} else {
		body = (
			<View
				className="flex-1"
				style={{
					paddingTop: edges.includes("top") ? insets.top : 0,
					paddingBottom: edges.includes("bottom") ? insets.bottom : 0,
					paddingLeft: edges.includes("left") ? insets.left : 0,
					paddingRight: edges.includes("right") ? insets.right : 0,
				}}
			>
				{replaced ?? (
					<View
						className={cn("flex-1", column, props.contentContainerClassName)}
					>
						{props.children}
					</View>
				)}
			</View>
		);
	}

	// One box for all three: a footer laid over the content (absolute) is placed in it, so it rises
	// with the keyboard; the keyboard's padding on KeyboardAvoidingView itself would not move it.
	const content = (
		<View className="flex-1">
			{props.header}
			{body}
			{!replaced && props.footer}
		</View>
	);

	if (!keyboard) {
		return (
			<View className={cn("flex-1", background)}>
				{props.backdrop}
				{content}
			</View>
		);
	}
	return (
		<View
			ref={keyboardAreaRef}
			className={cn("flex-1", background)}
			onLayout={() =>
				keyboardAreaRef.current?.measureInWindow((_x, y) => setWindowTop(y))
			}
		>
			{props.backdrop}
			<KeyboardAvoidingView
				className="flex-1"
				behavior={Platform.OS === "ios" ? "padding" : undefined}
				enabled={!scrollAvoidsKeyboard}
				keyboardVerticalOffset={windowTop ?? headerHeight}
			>
				{content}
			</KeyboardAvoidingView>
		</View>
	);
}
