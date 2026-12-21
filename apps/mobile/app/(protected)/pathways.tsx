import { Stack, useRouter } from "expo-router";
import { ChevronRight, FileUp, Plus } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { pathwayState } from "@/lib/pathway/position";
import { placeText } from "@/lib/pathway/start";
import { usePathways } from "@/lib/queries/pathways";
import type { PathwayDetail } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

function PathwayRow(props: { pathway: PathwayDetail; label?: string }) {
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const pathway = props.pathway;
	const state = pathwayState(
		pathway.id,
		pathway.stages,
		pathway.transitions,
		today,
	);
	return (
		<Pressable
			onPress={() => router.push(`/pathway/${pathway.id}`)}
			accessibilityRole="button"
			className="flex-row items-center gap-3 rounded-card bg-surface p-4 active:opacity-70"
		>
			<View className="flex-1 gap-0.5">
				<Text className="text-base font-semibold" numberOfLines={2}>
					{pathway.name}
				</Text>
				<Text className="text-sm text-muted">
					{[props.label, placeText(pathway.stages, state)]
						.filter(Boolean)
						.join(" · ")}
				</Text>
			</View>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// Every pathway of the user: the main one, the parallel ones, and the archived ones apart
export default function PathwaysScreen() {
	const router = useRouter();
	const pathways = usePathways();
	const all = pathways.data ?? [];
	const current = all.filter((pathway) => pathway.archived_at === null);
	const archived = all.filter((pathway) => pathway.archived_at !== null);

	return (
		<>
			<Stack.Screen options={{ headerTitle: "Mes programmes" }} />
			<Screen
				contentContainerClassName="gap-3"
				state={{
					isLoading: pathways.isLoading,
					error:
						!!pathways.error &&
						!pathways.data &&
						errorMessage(
							pathways.error,
							"Impossible de charger tes programmes.",
						),
					onRetry: () => pathways.refetch(),
				}}
			>
				{current.length === 0 && (
					<Text className="py-4 text-center text-muted">
						Un programme suit des étapes sur plusieurs semaines. Il ne commence
						que quand tu le décides.
					</Text>
				)}
				{current.map((pathway, index) => (
					<PathwayRow
						key={pathway.id}
						pathway={pathway}
						label={index === 0 && current.length > 1 ? "Principal" : undefined}
					/>
				))}
				<Button
					variant="secondary"
					onPress={() => router.push("/pathway-edit/new")}
				>
					<Button.Icon icon={Plus} />
					<Button.Label>Créer un programme</Button.Label>
				</Button>
				{/* The same screen as Réglages → Importer des données */}
				<Button variant="ghost" onPress={() => router.push("/import")}>
					<Button.Icon icon={FileUp} />
					<Button.Label>Importer un programme</Button.Label>
				</Button>
				{archived.length > 0 && (
					<View className="gap-3 pt-4">
						<Text className="text-sm font-medium text-muted">Archivés</Text>
						{archived.map((pathway) => (
							<PathwayRow key={pathway.id} pathway={pathway} />
						))}
					</View>
				)}
			</Screen>
		</>
	);
}
