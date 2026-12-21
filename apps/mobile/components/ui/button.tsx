import * as Haptics from "expo-haptics";
import {
	Button as HeroButton,
	useButton,
	type ButtonRootProps,
	type ButtonVariant,
} from "heroui-native";
import type { LucideIcon } from "lucide-react-native";
import {
	ActivityIndicator,
	useWindowDimensions,
	View,
	type GestureResponderEvent,
	type ViewProps,
} from "react-native";

import { useThemeColors, type ThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** The color of a label, for what is drawn next to it. The labels' own colors are in global.css. */
const ICON_COLOR = {
	primary: "accentForeground",
	secondary: "foreground",
	tertiary: "foreground",
	outline: "foreground",
	ghost: "brand",
	danger: "dangerForeground",
	"danger-soft": "destructive",
} as const satisfies Record<ButtonVariant, keyof ThemeColors>;

// A small button is 40 pt high: what is missing to the 44 pt of a touch target
const SMALL_HIT_SLOP = { top: 4, bottom: 4, left: 4, right: 4 };

export type ButtonProps = ButtonRootProps & {
	onPress?: (event: GestureResponderEvent) => void;
	/**
	 * The action is running: a spinner takes the place of the content, which keeps its room so the
	 * button does not change width, and presses are ignored. Pass it (even false) from the first
	 * render of a button that can be pending. For an action whose result the user has to wait for; a
	 * write that can go on behind does not need it.
	 */
	isPending?: boolean;
	/**
	 * Felt on the press itself: "success" for what is noted at once (« Fait comme prévu »), "light" for
	 * another action that matters. Nothing by default. Not for an action that can still fail in front
	 * of the user: call Haptics once it succeeded.
	 */
	haptic?: "light" | "success";
};

function ButtonRoot(props: ButtonProps) {
	const colors = useThemeColors();
	const { isPending, haptic, children, ...rootProps } = props;

	const handlePress = (event: GestureResponderEvent) => {
		if (isPending) return;
		if (haptic === "success") {
			Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
		} else if (haptic === "light") {
			Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		}
		props.onPress?.(event);
	};

	return (
		<HeroButton
			hitSlop={props.size === "sm" ? SMALL_HIT_SLOP : undefined}
			{...rootProps}
			onPress={handlePress}
			accessibilityState={{
				disabled: !!props.isDisabled || !!isPending,
				busy: !!isPending,
				...props.accessibilityState,
			}}
		>
			{isPending === undefined ? (
				children
			) : (
				<>
					<View
						className={cn(
							"shrink flex-row items-center justify-center gap-2",
							isPending && "opacity-0",
						)}
					>
						{typeof children === "string" ? (
							<HeroButton.Label>{children}</HeroButton.Label>
						) : (
							// Same nodes, typed from HeroUI's copy of the React types
							(children as ViewProps["children"])
						)}
					</View>
					{isPending && (
						<View className="absolute inset-0 items-center justify-center">
							<ActivityIndicator
								size="small"
								color={colors[ICON_COLOR[props.variant ?? "primary"]]}
							/>
						</View>
					)}
				</>
			)}
		</HeroButton>
	);
}

/** An icon in the color and at the size of its button's label, which it follows at large text sizes */
function ButtonIcon(props: { icon: LucideIcon; isFilled?: boolean }) {
	const colors = useThemeColors();
	const { size, variant } = useButton();
	const { fontScale } = useWindowDimensions();
	const color = colors[ICON_COLOR[variant]];
	const Icon = props.icon;
	return (
		<Icon
			size={(size === "sm" ? 16 : 18) * Math.min(fontScale, 1.75)}
			color={color}
			fill={props.isFilled ? color : "none"}
		/>
	);
}

/**
 * The app's button: HeroUI's, same props and same parts (Button.Label), plus Button.Icon and
 * isPending. Four looks, from the most to the least important; a screen has one filled button.
 * - filled: "primary", the screen's action
 * - soft: "secondary" ("tertiary" and "outline" look the same), a neutral block
 * - text: "ghost", the accent alone
 * - destructive: "danger-soft" to ask for a deletion, "danger" (filled) to confirm it
 *
 * Two heights: 52 pt ("md", the default, and "lg") and 40 pt ("sm", in a row or a card). Looks and
 * sizes are set on HeroUI's classes in global.css.
 */
export const Button = Object.assign(ButtonRoot, {
	Label: HeroButton.Label,
	Icon: ButtonIcon,
});
