import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import type { ProgramPosition } from "@/lib/pathway/home";
import { cn } from "@/lib/utils";

// Where the user is, at the top of « Aujourd’hui »: the date, « Phase 1 sur 4 · semaine 2 », the stage's
// name, and one segment per stage. Opens the whole program. Without a started program, only the date.
// Its text stops growing before the largest sizes: the thing to do now has to stay on the first screen.
export function HomePosition(props: {
	date: string;
	position: ProgramPosition | null;
}) {
	const router = useRouter();
	const position = props.position;
	if (!position) {
		return (
			<Text
				className="text-2xl font-semibold"
				maxFontSizeMultiplier={1.4}
				accessibilityRole="header"
			>
				{props.date}
			</Text>
		);
	}
	return (
		<Pressable
			onPress={() => router.push("/plan")}
			accessibilityRole="button"
			accessibilityLabel={[props.date, position.title, position.name]
				.filter(Boolean)
				.join(", ")}
			accessibilityHint="Ouvre tout le programme"
			className="gap-3 active:opacity-70"
		>
			<View className="gap-0.5">
				<Text className="text-sm text-muted" maxFontSizeMultiplier={1.7}>
					{props.date}
				</Text>
				<Text className="text-2xl font-semibold" maxFontSizeMultiplier={1.4}>
					{position.title}
				</Text>
				{position.name ? (
					<Text
						className="text-base text-muted"
						maxFontSizeMultiplier={1.7}
						numberOfLines={2}
					>
						{position.name}
					</Text>
				) : null}
			</View>
			{position.steps.length > 1 && (
				<View className="flex-row gap-1.5">
					{position.steps.map((step, index) => (
						<View
							key={index}
							className={cn(
								"h-1.5 flex-1 rounded-full",
								step === "current"
									? "bg-accent"
									: step === "past"
										? "bg-accent/45"
										: "bg-muted/25",
							)}
						/>
					))}
				</View>
			)}
		</Pressable>
	);
}
