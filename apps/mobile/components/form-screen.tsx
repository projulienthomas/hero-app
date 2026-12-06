import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef, type RefObject } from "react";
import {
	KeyboardAvoidingView,
	Platform,
	ScrollView,
	View,
	type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "@/lib/utils";

type Focusable = { focus: () => void };

/**
 * The fields of a form that a problem can point at: `field(name)` on the view that holds a field,
 * `input(name)` on its text input. `reveal(name)` scrolls the screen to that field and focuses its
 * input, so the first problem is seen on save.
 */
export function useFormScroll() {
	const scrollRef = useRef<ScrollView>(null);
	// ScrollView's innerViewRef is typed without null
	const contentRef = useRef<View>(null) as RefObject<View>;
	const fields = useRef(new Map<string, View>());
	const inputs = useRef(new Map<string, Focusable>());

	// Several names when one view holds several fields (a row of inputs)
	const field =
		(...names: string[]) =>
		(node: View | null) => {
			for (const name of names) {
				if (node) fields.current.set(name, node);
				else fields.current.delete(name);
			}
		};

	const input = (name: string) => (node: Focusable | null) => {
		if (node) inputs.current.set(name, node);
		else inputs.current.delete(name);
	};

	const reveal = (name: string) => {
		const node = fields.current.get(name);
		const content = contentRef.current;
		if (node && content) {
			node.measureLayout(content, (_x, y) =>
				scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true }),
			);
		}
		inputs.current.get(name)?.focus();
	};

	return { scrollRef, contentRef, field, input, reveal };
}

export type FormScroll = ReturnType<typeof useFormScroll>;

/**
 * A screen of fields under a navigation header: the screen background, a scroll view that keeps taps
 * on the fields and dismisses the keyboard on drag, the keyboard avoided by the height of the header
 * above it, and room for the home indicator at the end. Any screen of a stack or tabs navigator can
 * use it: without a header shown, the height is 0.
 */
export function FormScreen(props: {
	children: ViewProps["children"];
	/** From useFormScroll, to reveal a field */
	scroll?: FormScroll;
	contentContainerClassName?: string;
}) {
	const headerHeight = useHeaderHeight();
	const insets = useSafeAreaInsets();

	return (
		<KeyboardAvoidingView
			className="flex-1 bg-background"
			behavior={Platform.OS === "ios" ? "padding" : undefined}
			keyboardVerticalOffset={headerHeight}
		>
			<ScrollView
				ref={props.scroll?.scrollRef}
				innerViewRef={props.scroll?.contentRef}
				className="flex-1"
				contentContainerClassName={cn(
					"gap-6 p-4",
					props.contentContainerClassName,
				)}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
			>
				{props.children}
				<View style={{ height: insets.bottom + 16 }} />
			</ScrollView>
		</KeyboardAvoidingView>
	);
}
