import { View, type ViewProps } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useThemeColors } from "@/lib/theme";

// Above this many segments, a ring reads better as one continuous arc
const MAX_SEGMENTS = 12;

// A ring that fills with the accent color over the border color, with its content in the middle.
// With `segments`, it is cut into that many equal parts, `value` of them filled (the ring of the day);
// without, `value` is a share from 0 to 1.
export function ProgressRing(props: {
	value: number;
	segments?: number;
	size: number;
	strokeWidth: number;
	children?: ViewProps["children"];
	accessibilityLabel?: string;
}) {
	const colors = useThemeColors();
	const radius = (props.size - props.strokeWidth) / 2;
	const circumference = 2 * Math.PI * radius;
	const center = props.size / 2;
	const segments =
		props.segments !== undefined && props.segments <= MAX_SEGMENTS
			? props.segments
			: 0;
	const share =
		props.segments !== undefined
			? props.segments === 0
				? 0
				: props.value / props.segments
			: props.value;

	// Each arc: its color, where it starts (a share of the turn, from the top, clockwise) and its length
	type Arc = { key: string; color: string; from: number; length: number };
	const arcs: Arc[] = [];
	if (segments > 1) {
		// A small gap between segments, never more than a third of one
		const gap = Math.min(props.strokeWidth * 0.8, circumference / segments / 3);
		for (let index = 0; index < segments; index += 1) {
			arcs.push({
				key: String(index),
				color: index < props.value ? colors.brand : colors.border,
				from: index / segments + gap / 2 / circumference,
				length: circumference / segments - gap,
			});
		}
	} else {
		const clamped = Math.max(0, Math.min(1, share));
		arcs.push({
			key: "track",
			color: colors.border,
			from: 0,
			length: circumference,
		});
		if (clamped > 0) {
			arcs.push({
				key: "value",
				color: colors.brand,
				from: 0,
				length: clamped * circumference,
			});
		}
	}

	return (
		<View
			style={{ width: props.size, height: props.size }}
			accessible={props.accessibilityLabel !== undefined}
			accessibilityLabel={props.accessibilityLabel}
		>
			<Svg width={props.size} height={props.size}>
				{arcs.map((arc) => (
					<Circle
						key={arc.key}
						cx={center}
						cy={center}
						r={radius}
						stroke={arc.color}
						strokeWidth={props.strokeWidth}
						fill="transparent"
						strokeDasharray={`${arc.length} ${circumference}`}
						strokeLinecap={segments > 1 ? "butt" : "round"}
						transform={`rotate(${-90 + arc.from * 360} ${center} ${center})`}
					/>
				))}
			</Svg>
			<View className="absolute inset-0 items-center justify-center">
				{props.children}
			</View>
		</View>
	);
}
