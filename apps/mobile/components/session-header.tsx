import { format } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

// The session's name and day, and whether it is done. The name opens the content of the day; a free
// session has no day to open.
export function SessionHeader(props: {
	title: string;
	date: string;
	isDone: boolean;
	onOpenDay: (() => void) | null;
}) {
	return (
		<View className="mb-4 flex-row items-center justify-between gap-3">
			<View className="flex-1">
				{props.onOpenDay ? (
					<Pressable
						onPress={props.onOpenDay}
						accessibilityRole="button"
						accessibilityHint="Affiche le contenu de la séance"
						hitSlop={10}
						className="flex-row items-center gap-3 active:opacity-50"
					>
						<Text className="mb-1 shrink text-2xl font-bold">
							{props.title}
						</Text>
						<Text className="text-sm text-muted">Au programme</Text>
					</Pressable>
				) : (
					<Text className="mb-1 text-2xl font-bold">{props.title}</Text>
				)}
				<Text className="text-sm text-muted">
					{format(new Date(props.date), "EEEE d MMMM yyyy", { locale: fr })}
				</Text>
			</View>
			<View
				className={cn(
					"rounded-full px-4 py-2",
					props.isDone ? "bg-success-soft" : "bg-warning-soft",
				)}
			>
				<Text
					className={cn(
						"text-sm font-medium",
						props.isDone
							? "text-success-soft-foreground"
							: "text-warning-soft-foreground",
					)}
				>
					{props.isDone ? "Terminée" : "En cours"}
				</Text>
			</View>
		</View>
	);
}
