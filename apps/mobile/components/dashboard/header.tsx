import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { useRouter } from "expo-router";
import { Skeleton } from "heroui-native";
import { ChevronRight, Settings } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import type { ProgramPosition } from "@/lib/pathway/home";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** « lundi 7 décembre », « mardi 1er décembre » */
const dateText = (date: Date) => format(date, "EEEE do MMMM", { locale: fr });

/** iOS « Réduire la transparence »; always false on Android, which has no such setting */
function useReduceTransparency() {
	const [isReduced, setIsReduced] = useState(false);
	useEffect(() => {
		AccessibilityInfo.isReduceTransparencyEnabled().then(setIsReduced);
		const subscription = AccessibilityInfo.addEventListener(
			"reduceTransparencyChanged",
			setIsReduced,
		);
		return () => subscription.remove();
	}, []);
	return isReduced;
}

// Réglages left the tab bar: a rare destination, behind this gear. The shadow is a boxShadow: unlike
// shadow*, it is not drawn under a translucent fill.
function SettingsButton() {
	const router = useRouter();
	const colors = useThemeColors();
	const isOpaque = useReduceTransparency();
	return (
		<Pressable
			onPress={() => router.push("/settings")}
			accessibilityRole="button"
			accessibilityLabel="Réglages"
			hitSlop={8}
			className={cn(
				"h-11 w-11 items-center justify-center rounded-full border active:opacity-70",
				isOpaque
					? "border-border bg-surface"
					: "border-surface bg-surface/70 dark:border-foreground/15",
			)}
			style={{ boxShadow: "0px 4px 14px rgba(30, 35, 60, 0.10)" }}
		>
			<Settings color={colors.foreground} size={20} strokeWidth={2} />
		</Pressable>
	);
}

/** One segment per stage; the title above already says « Phase 1 sur 4 » */
function StageBar(props: { steps: ProgramPosition["steps"] }) {
	return (
		<View className="flex-row gap-1.5">
			{props.steps.map((step, index) => (
				<View
					key={index}
					className={cn(
						"h-1 flex-1 rounded-full",
						step === "current"
							? "bg-accent"
							: step === "past"
								? "bg-accent/45"
								: "bg-muted/30",
					)}
				/>
			))}
		</View>
	);
}

// Where the user is in the program: « Phase 1 sur 4 · semaine 2 », the stage's name, the bar of the
// stages. Opens the whole program.
function PositionLink(props: { position: ProgramPosition }) {
	const router = useRouter();
	const colors = useThemeColors();
	const position = props.position;
	return (
		<Pressable
			onPress={() => router.push("/plan")}
			accessibilityRole="button"
			accessibilityLabel={[position.title, position.name]
				.filter(Boolean)
				.join(", ")}
			accessibilityHint="Ouvre tout le programme"
			className="min-h-11 justify-center gap-2.5 active:opacity-70"
		>
			<View className="flex-row items-center gap-3">
				<View className="flex-1 gap-0.5">
					<Text
						className="text-base font-semibold"
						style={{ fontVariant: ["tabular-nums"] }}
					>
						{position.title}
					</Text>
					{position.name ? (
						<Text className="text-sm text-muted" numberOfLines={2}>
							{position.name}
						</Text>
					) : null}
				</View>
				<ChevronRight size={18} color={colors.mutedForeground} />
			</View>
			{position.steps.length > 1 && <StageBar steps={position.steps} />}
		</Pressable>
	);
}

// Before the start there is no position yet, but the program can already be read. The card under the
// header names it and starts it: this line only opens it.
function UpcomingLink(props: { name: string }) {
	const router = useRouter();
	const colors = useThemeColors();
	return (
		<Pressable
			onPress={() => router.push("/plan")}
			accessibilityRole="button"
			accessibilityLabel={`Voir le programme, ${props.name}`}
			accessibilityHint="Ouvre tout le programme, sans le commencer"
			className="min-h-11 flex-row items-center gap-3 active:opacity-70"
		>
			<Text className="flex-1 text-base font-semibold">Voir le programme</Text>
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}

/** The room of PositionLink while the program loads, so that the main card does not move after */
function PositionPlaceholder() {
	return (
		<View
			className="gap-2.5"
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			<View className="h-11 justify-center gap-2">
				<Skeleton
					variant="pulse"
					className="h-4 w-3/5 rounded-full bg-muted/25"
				/>
				<Skeleton
					variant="pulse"
					className="h-3 w-2/5 rounded-full bg-muted/25"
				/>
			</View>
			<Skeleton
				variant="pulse"
				className="h-1 w-full rounded-full bg-muted/25"
			/>
		</View>
	);
}

/**
 * The top of « Aujourd’hui », in place of the native header (hidden on this screen): the title, the
 * date, Réglages, then where the user is in the program. It draws no background: the screen's shows
 * through.
 */
export function DashboardHeader(props: {
	now: Date;
	/** From programPosition; null before the start, or without a program */
	position: ProgramPosition | null;
	/** The name of the program shown while it is not started, else null */
	upcomingProgram: string | null;
	isLoading: boolean;
}) {
	const date = dateText(props.now);

	const program = () => {
		if (props.isLoading) return <PositionPlaceholder />;
		if (props.position) return <PositionLink position={props.position} />;
		if (props.upcomingProgram !== null) {
			return <UpcomingLink name={props.upcomingProgram} />;
		}
		return null;
	};

	return (
		<View className="gap-3">
			<View className="flex-row items-start gap-3">
				<View
					className="flex-1 gap-1"
					accessible
					accessibilityRole="header"
					accessibilityLabel={`Aujourd’hui, ${date}`}
				>
					{/* Already large: it grows less than the rest, to stay on one line beside the gear */}
					<Text
						className="text-[32px] font-semibold leading-[38px] tracking-[-0.8px]"
						numberOfLines={1}
						adjustsFontSizeToFit
						minimumFontScale={0.8}
						maxFontSizeMultiplier={1.3}
					>
						Aujourd’hui
					</Text>
					<Text
						className="text-xs font-medium uppercase tracking-[1.5px] text-muted"
						style={{ fontVariant: ["tabular-nums"] }}
					>
						{date}
					</Text>
				</View>
				<SettingsButton />
			</View>
			{program()}
		</View>
	);
}
