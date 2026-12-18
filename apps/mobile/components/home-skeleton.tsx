import { Skeleton } from "heroui-native";
import { View, type ViewProps } from "react-native";

import { cn } from "@/lib/utils";

// The home screen while its queries load: the shape of its sections (the day's rows, a pathway, the
// week's dots) instead of a spinner, so nothing jumps when they arrive. HeroUI's pulse stops with the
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

function Section(props: {
	labelWidth: string;
	children: ViewProps["children"];
}) {
	return (
		<View className="gap-2">
			<View className="px-1">
				{/* On the screen's gray, the gray of a block barely shows: a darker one */}
				<Bar className={cn("h-3 bg-muted/25", props.labelWidth)} />
			</View>
			<View className="rounded-card bg-surface px-4">{props.children}</View>
		</View>
	);
}

function Row(props: { isFirst: boolean }) {
	return (
		<View
			className={cn(
				"flex-row items-center gap-3 py-3",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Skeleton variant="pulse" className="h-7 w-7 rounded-full bg-default" />
			<View className="flex-1 gap-1.5">
				<Bar className="h-4 w-2/3" />
				<Bar className="h-3 w-5/6" />
			</View>
			<Skeleton variant="pulse" className="h-8 w-16 rounded-full bg-default" />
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
			<Section labelWidth="w-24">
				<Row isFirst />
				<Row isFirst={false} />
			</Section>
			<Section labelWidth="w-28">
				<View className="gap-3 py-4">
					<Bar className="h-4 w-1/2" />
					<Bar className="h-2 w-full" />
					<Bar className="h-3 w-3/4" />
				</View>
			</Section>
			<Section labelWidth="w-20">
				<View className="flex-row justify-between py-4">
					{Array.from({ length: 7 }, (_, i) => (
						<Skeleton
							key={i}
							variant="pulse"
							className="h-8 w-8 rounded-full bg-default"
						/>
					))}
				</View>
			</Section>
		</View>
	);
}
