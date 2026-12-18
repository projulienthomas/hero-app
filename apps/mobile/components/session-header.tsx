import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

// The session's name on its own line, then its day and whether it is done. Nothing here is pressable:
// the day's content is the list of exercises below.
export function SessionHeader(props: {
	title: string;
	date: string;
	isDone: boolean;
}) {
	const day = format(new Date(props.date), "EEEE d MMMM yyyy", { locale: fr });
	return (
		<View className="gap-2">
			<Text
				className="text-2xl font-semibold"
				numberOfLines={2}
				accessibilityRole="header"
			>
				{props.title}
			</Text>
			<View className="flex-row flex-wrap items-center gap-2">
				<Text className="text-sm text-muted">
					{day.replace(/^./, (c) => c.toUpperCase())}
				</Text>
				{/* The tint stays on the background; the text is the foreground, readable on it */}
				<View
					className={cn(
						"rounded-full px-2.5 py-0.5",
						props.isDone ? "bg-success-soft" : "bg-warning-soft",
					)}
				>
					<Text className="text-xs font-semibold text-foreground">
						{props.isDone ? "Terminée" : "En cours"}
					</Text>
				</View>
			</View>
		</View>
	);
}
