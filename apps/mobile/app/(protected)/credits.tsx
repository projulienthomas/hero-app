import { ExternalLink } from "lucide-react-native";
import {
	ActivityIndicator,
	Linking,
	Pressable,
	ScrollView,
	View,
} from "react-native";

import { Text } from "@/components/ui/text";
import { useMovementImageSources, useMovements } from "@/lib/queries/movements";
import type { Movement } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

// Where the movement library comes from: each image source with its license, its note and, when the
// license asks for it, every image with its author and its page
export default function Credits() {
	const sources = useMovementImageSources();
	const movements = useMovements();

	if (sources.isPending) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<ActivityIndicator />
			</View>
		);
	}

	const library = (movements.data ?? []).filter((m) => m.owner_id === null);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="gap-6 p-4"
		>
			<Text className="text-muted">
				La plupart des exercices de la bibliothèque viennent de free-exercise-db
				(noms, muscles, consignes en anglais) ; quelques-uns ont été ajoutés
				avec leurs illustrations. Les images viennent des sources ci-dessous,
				sans relecture par un professionnel.
			</Text>
			{sources.isError && (
				<Text className="text-danger">
					Impossible de charger les sources des images.
				</Text>
			)}
			{(sources.data ?? []).map((source) => {
				const shown = library.filter((m) => m.image_source === source.id);
				const credited = shown.filter((m) => m.image_author);
				return (
					<View key={source.id} className="gap-2">
						<Text className="text-lg font-semibold text-foreground">
							{source.name}
						</Text>
						{movements.data && (
							<Text className="text-sm text-muted">
								{shown.length} exercice{shown.length > 1 ? "s" : ""}
							</Text>
						)}
						<ExternalLinkRow label="Source" url={source.url} />
						<ExternalLinkRow
							label={`Licence : ${source.license}`}
							url={source.license_url}
						/>
						{source.note && (
							<Text className="text-sm text-foreground">{source.note}</Text>
						)}
						{credited.map((movement) => (
							<CreditedImage key={movement.id} movement={movement} />
						))}
					</View>
				);
			})}
		</ScrollView>
	);
}

function CreditedImage(props: { movement: Movement }) {
	return (
		<View className="gap-1 rounded-md border border-border p-3">
			<Text className="text-foreground">{props.movement.name}</Text>
			<Text className="text-sm text-muted">
				Auteur : {props.movement.image_author}
			</Text>
			<ExternalLinkRow
				label="Page de l'image"
				url={props.movement.image_source_url}
			/>
		</View>
	);
}

function ExternalLinkRow(props: { label: string; url: string | null }) {
	const themeColors = useThemeColors();
	if (!props.url)
		return <Text className="text-sm text-muted">{props.label}</Text>;
	const url = props.url;
	return (
		<Pressable
			onPress={() => Linking.openURL(url)}
			accessibilityRole="link"
			accessibilityHint={url}
			className="flex-row items-center gap-1"
		>
			<Text className="text-sm text-accent underline">{props.label}</Text>
			<ExternalLink size={14} color={themeColors.brand} />
		</Pressable>
	);
}
