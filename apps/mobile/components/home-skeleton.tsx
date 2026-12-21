import { Skeleton } from "heroui-native";
import { View } from "react-native";

import { cn } from "@/lib/utils";

// The home screen while its queries load: the shape of its parts (the position, « Maintenant », the
// rest of the day) instead of a spinner, so nothing jumps when they arrive. HeroUI's pulse stops with the
// system's « Réduire les animations ». Its blocks take the gray of a block (default), lighter than
// HeroUI's, and its bars are pills.

function Bar(props: { className: string }) {
	return (
		<Skeleton
			variant="pulse"
			className={cn("rounded-full bg-default", props.className)}
		/>
	);
}

// The gray of a block barely shows on the screen's own: a darker one there
const ON_BACKGROUND = "bg-muted/25";

function Row(props: { isFirst: boolean }) {
	return (
		<View
			className={cn(
				"min-h-14 justify-center gap-1.5 py-3",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Bar className="h-4 w-1/2" />
			<Bar className="h-3 w-3/4" />
		</View>
	);
}

export function HomeSkeleton() {
	return (
		<View
			className="gap-6"
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel="Chargement de la journée"
		>
			<Bar className={cn("h-1.5 w-full", ON_BACKGROUND)} />
			<View className="gap-5 rounded-card bg-surface p-5">
				<View className="gap-2">
					<Bar className="h-3 w-24" />
					<Bar className="h-5 w-2/3" />
					<Bar className="h-4 w-1/2" />
				</View>
				<Skeleton
					variant="pulse"
					className="h-[52px] w-full rounded-2xl bg-default"
				/>
			</View>
			<View className="gap-2">
				<View className="px-1">
					<Bar className={cn("h-3 w-32", ON_BACKGROUND)} />
				</View>
				<View className="rounded-card bg-surface px-4">
					<Row isFirst />
					<Row isFirst={false} />
				</View>
			</View>
		</View>
	);
}
