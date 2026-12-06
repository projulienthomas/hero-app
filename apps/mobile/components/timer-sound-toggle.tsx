import { Volume2Icon, VolumeXIcon } from "lucide-react-native";
import { Pressable } from "react-native";

import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// Sound on / off for the end of a countdown, in the foreground (lib/timer/end-alert.ts)
export function TimerSoundToggle(props: {
	isMuted: boolean;
	onToggle: () => void;
	className?: string;
}) {
	const themeColors = useThemeColors();
	return (
		<Pressable
			onPress={props.onToggle}
			accessibilityRole="button"
			accessibilityLabel={props.isMuted ? "Activer le son" : "Couper le son"}
			hitSlop={8}
			className={cn(
				"h-9 w-9 items-center justify-center rounded-full bg-background",
				props.className,
			)}
		>
			{props.isMuted ? (
				<VolumeXIcon size={18} color={themeColors.mutedForeground} />
			) : (
				<Volume2Icon size={18} color={themeColors.brand} />
			)}
		</Pressable>
	);
}
