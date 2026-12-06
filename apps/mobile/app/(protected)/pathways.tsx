import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { ChevronRight, FileUp, Plus } from "lucide-react-native";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { positionText } from "@/components/pathway-summary";
import { StageDots } from "@/components/pathway-timeline";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { pathwayState, timeline } from "@/lib/pathway/position";
import { usePathways } from "@/lib/queries/pathways";
import type { PathwayDetail } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

function PathwayRow(props: { pathway: PathwayDetail; label: string }) {
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const pathway = props.pathway;
	const overview = {
		state: pathwayState(pathway.id, pathway.stages, pathway.transitions, today),
		segments: timeline(pathway.stages, pathway.transitions, today),
		evaluation: null,
		proposal: null,
	};
	return (
		<Pressable
			onPress={() => router.push(`/pathway/${pathway.id}`)}
			accessibilityRole="button"
			className="flex-row items-center gap-3 rounded-2xl bg-surface p-4 active:opacity-70"
		>
			<View className="flex-1 gap-1.5">
				<Text className="text-xs text-muted">{props.label}</Text>
				<Text className="text-base font-semibold" numberOfLines={1}>
					{pathway.name}
				</Text>
				<StageDots segments={overview.segments} />
			</View>
			<Text className="text-sm text-muted">
				{positionText({ pathway, overview })}
			</Text>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// Every pathway of the user: the main one, the parallel ones, and the archived ones apart
export default function PathwaysScreen() {
	const router = useRouter();
	const colors = useThemeColors();
	const pathways = usePathways();
	const all = pathways.data ?? [];
	const current = all.filter((pathway) => pathway.archived_at === null);
	const archived = all.filter((pathway) => pathway.archived_at !== null);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="gap-3 p-4 pb-16"
		>
			{pathways.isLoading ? (
				<ActivityIndicator />
			) : pathways.error && !pathways.data ? (
				<View className="items-center gap-4 py-8">
					<Text className="text-center text-muted">
						{errorMessage(
							pathways.error,
							"Impossible de charger les parcours.",
						)}
					</Text>
					<Button variant="secondary" onPress={() => pathways.refetch()}>
						<Button.Label>Réessayer</Button.Label>
					</Button>
				</View>
			) : (
				<>
					{current.length === 0 && (
						<Text className="py-4 text-center text-muted">
							Un parcours suit des étapes sur plusieurs semaines : tu fixes les
							critères pour passer de l’une à l’autre.
						</Text>
					)}
					{current.map((pathway, index) => (
						<PathwayRow
							key={pathway.id}
							pathway={pathway}
							label={index === 0 ? "Parcours principal" : "Piste"}
						/>
					))}
					<Button
						variant="secondary"
						onPress={() => router.push("/pathway-edit/new")}
					>
						<Plus size={16} color={colors.foreground} />
						<Button.Label>Créer un parcours</Button.Label>
					</Button>
					{/* The same screen as Réglages → Importer un parcours */}
					<Button variant="ghost" onPress={() => router.push("/import")}>
						<FileUp size={16} color={colors.foreground} />
						<Button.Label>Importer un parcours</Button.Label>
					</Button>
					{archived.length > 0 && (
						<View className="gap-3 pt-4">
							<Text className="text-sm font-medium text-muted">Archivés</Text>
							{archived.map((pathway) => (
								<PathwayRow
									key={pathway.id}
									pathway={pathway}
									label="Archivé"
								/>
							))}
						</View>
					)}
				</>
			)}
		</ScrollView>
	);
}
