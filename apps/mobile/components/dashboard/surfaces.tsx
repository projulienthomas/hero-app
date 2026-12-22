import { memo, useState, useSyncExternalStore } from "react";
import {
	AccessibilityInfo,
	Platform,
	StyleSheet,
	View,
	type StyleProp,
	type ViewProps,
	type ViewStyle,
} from "react-native";
import Svg, {
	Defs,
	LinearGradient,
	RadialGradient,
	Rect,
	Stop,
} from "react-native-svg";

import { useColorScheme } from "@/lib/useColorScheme";
import { cn } from "@/lib/utils";

type SurfaceProps = {
	children?: ViewProps["children"];
	/** The container's own style: padding, gap, margins */
	style?: StyleProp<ViewStyle>;
};

// What the system asks of the surfaces, read once for all the cards of the screen
type Legibility = {
	/** « Réduire la transparence »: the cards turn opaque */
	isOpaque: boolean;
	/** « Augmenter le contraste »: opaque too, with a visible edge and no decoration under the text */
	isHighContrast: boolean;
};

let legibility: Legibility = { isOpaque: false, isHighContrast: false };
let isWatching = false;
const listeners = new Set<() => void>();

function setLegibility(change: Partial<Legibility>) {
	legibility = { ...legibility, ...change };
	listeners.forEach((listener) => listener());
}

const setOpaque = (isOpaque: boolean) => setLegibility({ isOpaque });
const setHighContrast = (isHighContrast: boolean) =>
	setLegibility({ isHighContrast });

// Started by the first surface shown, then kept for the life of the app
function watchLegibility() {
	if (isWatching) return;
	isWatching = true;
	if (Platform.OS === "ios") {
		AccessibilityInfo.addEventListener("reduceTransparencyChanged", setOpaque);
		AccessibilityInfo.addEventListener(
			"darkerSystemColorsChanged",
			setHighContrast,
		);
		AccessibilityInfo.isReduceTransparencyEnabled().then(setOpaque);
		AccessibilityInfo.isDarkerSystemColorsEnabled().then(setHighContrast);
	} else if (Platform.OS === "android") {
		AccessibilityInfo.addEventListener(
			"highTextContrastChanged",
			setHighContrast,
		);
		AccessibilityInfo.isHighTextContrastEnabled().then(setHighContrast);
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	watchLegibility();
	return () => {
		listeners.delete(listener);
	};
}

const getLegibility = () => legibility;

function useLegibility() {
	return useSyncExternalStore(subscribe, getLegibility, getLegibility);
}

type GradientStop = [offset: number, color: string, opacity: number];
type Light = {
	/** Shares of the box: a light stretches with it, whatever the size of the text */
	cx: number;
	cy: number;
	r: number;
	stops: GradientStop[];
};
type Painting = {
	base: string;
	lights: Light[];
	/** Top to bottom, over the lights */
	veil?: GradientStop[];
};

/** From 1 to 0 along half a cosine: flat at both ends, so that no light shows a peak, a rim or a band */
const SOFT_FALL = Array.from({ length: 9 }, (_, index) => {
	const offset = index / 8;
	return { offset, strength: (1 + Math.cos(Math.PI * offset)) / 2 };
});

/** A light without a visible shape: it fades out softly up to its radius */
const glow = (
	cx: number,
	cy: number,
	r: number,
	color: string,
	opacity = 1,
): Light => ({
	cx,
	cy,
	r,
	stops: SOFT_FALL.map(({ offset, strength }) => [
		offset,
		color,
		opacity * strength,
	]),
});

/** A color that settles softly from `start` to the bottom of the box */
const settle = (start: number, color: string): GradientStop[] =>
	SOFT_FALL.map(({ offset, strength }) => [
		start + (1 - start) * offset,
		color,
		1 - strength,
	]);

// The colors below are pigments of the painting, not tokens: no text or control takes them. Their
// lightness is bounded, at any point, by what sits on them: 4.5:1 for the foreground token, even at 80%,
// and on the main card 3:1 for the filled button, which is the accent in light and, set in hero.tsx, the
// light accent-text in dark. The plain dark accent would sink into this night.
const BACKDROP: Record<"light" | "dark", Painting> = {
	light: {
		base: "#F4F1EE",
		lights: [
			glow(0.02, 0.04, 0.7, "#FBD6B6"),
			glow(1.04, 0.32, 0.6, "#D0ECDD"),
			glow(1, 0.72, 0.45, "#F7DDDC", 0.8),
			glow(0.12, 1.02, 0.68, "#D3DDFB"),
		],
	},
	dark: {
		base: "#161B2F",
		lights: [
			glow(0.02, 0.02, 0.75, "#26264A", 0.9),
			glow(1.04, 0.34, 0.65, "#2E2140", 0.85),
			glow(0.12, 1.02, 0.75, "#202D60", 0.85),
		],
	},
};

const HERO: Record<"light" | "dark", Painting> = {
	light: {
		base: "#FACBA6",
		lights: [
			glow(0.1, 0.34, 0.75, "#FBCB86"),
			glow(0.8, 0.46, 0.7, "#FCB68A"),
			glow(0, 0, 0.6, "#F3E3CC", 0.9),
			glow(1.02, 0, 0.65, "#EBCFDC"),
		],
		veil: settle(0.35, "#CDD3F0"),
	},
	dark: {
		base: "#2B3260",
		lights: [
			glow(0.05, 0, 0.7, "#46509A"),
			glow(1, 0.02, 0.7, "#5E3A6E"),
			glow(0.9, 0.55, 0.6, "#43305F", 0.8),
		],
		veil: settle(0.4, "#2A3A6E"),
	},
};

const stopsOf = (stops: GradientStop[]) =>
	stops.map(([offset, color, opacity]) => (
		<Stop
			key={offset}
			offset={offset}
			stopColor={color}
			stopOpacity={opacity}
		/>
	));

// One static drawing, painted again only when its size or the theme changes, never while scrolling.
// The gradients are shares of the box: no measure, no second render.
const Paint = memo(function Paint(props: { id: string; painting: Painting }) {
	const { base, lights, veil } = props.painting;
	const layers = lights.map((_, index) => `${props.id}-${index}`);
	if (veil) layers.push(`${props.id}-veil`);
	return (
		<Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
			<Defs>
				{lights.map((light, index) => (
					<RadialGradient
						key={index}
						id={`${props.id}-${index}`}
						cx={light.cx}
						cy={light.cy}
						r={light.r}
					>
						{stopsOf(light.stops)}
					</RadialGradient>
				))}
				{veil && (
					<LinearGradient id={`${props.id}-veil`} x1={0} y1={0} x2={0} y2={1}>
						{stopsOf(veil)}
					</LinearGradient>
				)}
			</Defs>
			<Rect width="100%" height="100%" fill={base} />
			{layers.map((id) => (
				<Rect key={id} width="100%" height="100%" fill={`url(#${id})`} />
			))}
		</Svg>
	);
});

/** Decoration: never touched, never read out by VoiceOver or TalkBack */
const DECORATION = {
	pointerEvents: "none",
	accessible: false,
	accessibilityElementsHidden: true,
	importantForAccessibility: "no-hide-descendants",
} as const satisfies ViewProps;

/**
 * The light behind the home screen: peach at the top left, mint on the right, periwinkle at the bottom.
 * Fills its parent; placed before the scroll view, it stays still while the cards scroll. With more
 * contrast asked, the plain background of the app.
 */
export function DashboardBackdrop() {
	const { colorScheme, isDarkColorScheme } = useColorScheme();
	const { isHighContrast } = useLegibility();
	return (
		<View
			{...DECORATION}
			className="bg-background"
			style={StyleSheet.absoluteFill}
		>
			{!isHighContrast && (
				<Paint
					key={colorScheme}
					id={`backdrop-${colorScheme}`}
					painting={isDarkColorScheme ? BACKDROP.dark : BACKDROP.light}
				/>
			)}
		</View>
	);
}

/**
 * A translucent card, without padding. The light under it is already diffuse, so nothing is blurred
 * live. Opaque when the system asks for less transparency or more contrast.
 */
export function GlassCard(props: SurfaceProps) {
	const { isDarkColorScheme } = useColorScheme();
	const { isOpaque, isHighContrast } = useLegibility();
	const isSolid = isOpaque || isHighContrast;
	return (
		<View
			className={cn(
				isSolid && "bg-surface",
				isOpaque && "border-border",
				isHighContrast && "border-muted",
			)}
			style={[
				styles.glass,
				isDarkColorScheme ? styles.shadowDark : styles.shadowLight,
				!isSolid && (isDarkColorScheme ? styles.glassDark : styles.glassLight),
				props.style,
			]}
		>
			{props.children}
		</View>
	);
}

/**
 * The main card of the screen, without padding: apricot light settling into cold lilac, or a night of
 * indigo, periwinkle and plum. Its text takes the foreground token (ink in light, white in dark),
 * never muted nor accent: those two are not readable everywhere on it. With more contrast asked, a plain
 * card with a visible edge.
 */
export function HeroSurface(props: SurfaceProps) {
	const { colorScheme, isDarkColorScheme } = useColorScheme();
	const { isHighContrast } = useLegibility();
	// iOS can keep the previous SVG clip when the list opens or Dynamic Type changes.
	// Remount only the decorative layer, never the buttons or the expanded list.
	const [size, setSize] = useState("");
	return (
		<View
			className="bg-surface"
			style={[
				styles.hero,
				isDarkColorScheme ? styles.shadowDark : styles.heroShadowLight,
				props.style,
			]}
		>
			{!isHighContrast && (
				<View
					{...DECORATION}
					style={StyleSheet.absoluteFill}
					onLayout={({ nativeEvent: { layout } }) => {
						setSize(`${layout.width}x${layout.height}`);
					}}
				>
					<Paint
						key={colorScheme + size}
						id={`hero-${colorScheme}`}
						painting={isDarkColorScheme ? HERO.dark : HERO.light}
					/>
				</View>
			)}
			{/* Over the painting, under the content: a border on the card itself would frame the drawing */}
			<View
				{...DECORATION}
				className={cn(isHighContrast && "border-muted")}
				style={[
					styles.heroEdge,
					!isHighContrast &&
						(isDarkColorScheme ? styles.heroEdgeDark : styles.heroEdgeLight),
				]}
			/>
			{props.children}
		</View>
	);
}

const GLASS_RADIUS = 28;
const HERO_RADIUS = 32;

const styles = StyleSheet.create({
	glass: {
		borderRadius: GLASS_RADIUS,
		borderCurve: "continuous",
		borderWidth: 1,
		overflow: "hidden",
	},
	glassLight: {
		backgroundColor: "rgba(255, 253, 249, 0.72)",
		borderColor: "rgba(255, 255, 255, 0.9)",
	},
	glassDark: {
		backgroundColor: "rgba(29, 36, 53, 0.78)",
		borderColor: "rgba(214, 226, 255, 0.12)",
	},
	hero: {
		borderRadius: HERO_RADIUS,
		borderCurve: "continuous",
		overflow: "hidden",
	},
	heroEdge: {
		...StyleSheet.absoluteFill,
		borderRadius: HERO_RADIUS,
		borderCurve: "continuous",
		borderWidth: 1,
	},
	heroEdgeLight: { borderColor: "rgba(255, 255, 255, 0.6)" },
	heroEdgeDark: { borderColor: "rgba(206, 214, 255, 0.18)" },
	// boxShadow is drawn outside the box only: it does not darken a translucent card
	shadowLight: { boxShadow: "0 8px 24px rgba(58, 52, 84, 0.08)" },
	shadowDark: { boxShadow: "0 10px 28px rgba(0, 0, 0, 0.28)" },
	heroShadowLight: { boxShadow: "0 12px 30px rgba(112, 84, 120, 0.16)" },
});
