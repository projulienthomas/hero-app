import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { ChevronRight, MapPin, Plus } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { equipmentLine } from "@/lib/equipment/places";
import { errorMessage } from "@/lib/errors";
import { usePlaces } from "@/lib/queries/places";
import type { PlaceRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

const kg = (value: number) => String(value).replace(".", ",");

// « haltères dès 2 kg, de 2 en 2 · 5 niveaux d’élastiques »
function loadsLine(place: PlaceRow) {
	const parts: string[] = [];
	if (place.equipment.includes("dumbbell") && place.dumbbell_min_kg) {
		const step = place.dumbbell_step_kg;
		parts.push(
			step
				? `haltères dès ${kg(place.dumbbell_min_kg)} kg, de ${kg(step)} en ${kg(step)}`
				: `haltères de ${kg(place.dumbbell_min_kg)} kg`,
		);
	}
	if (place.equipment.includes("bands") && place.band_levels)
		parts.push(
			`${place.band_levels} niveau${place.band_levels > 1 ? "x" : ""} d’élastiques`,
		);
	return parts.join(" · ");
}

function PlaceRowItem(props: { place: PlaceRow; onPress: () => void }) {
	const colors = useThemeColors();
	const loads = loadsLine(props.place);
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className="flex-row items-center gap-3 rounded-2xl bg-surface p-4 active:opacity-70"
		>
			<MapPin size={20} color={colors.brand} />
			<View className="flex-1 gap-0.5">
				<Text className="text-base font-semibold">{props.place.name}</Text>
				<Text className="text-sm text-muted">
					{equipmentLine(props.place)}
				</Text>
				{loads !== "" && <Text className="text-sm text-muted">{loads}</Text>}
			</View>
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}

// « Mon matériel » (ADR-0013): the places where the user trains and what they have at each. « Où
// es-tu ? » reads them at the start of a session to pick each exercise's variant.
export default function PlacesScreen() {
	const router = useRouter();
	const colors = useThemeColors();
	const places = usePlaces();
	const list = places.data ?? [];

	return (
		<Screen
			contentContainerClassName="gap-4"
			state={{
				isLoading: places.isLoading,
				error:
					!!places.error &&
					!places.data &&
					errorMessage(places.error, "Impossible de charger tes lieux."),
				onRetry: () => places.refetch(),
			}}
		>
			<Text className="text-muted">
				Indique où tu t’entraînes et le matériel que tu as à chaque endroit. Au
				début d’une séance, l’app te demande où tu es et prend pour chaque
				exercice la variante de ton programme que ce matériel permet.
			</Text>
			{list.map((place) => (
				<PlaceRowItem
					key={place.id}
					place={place}
					onPress={() => router.push(`/place-edit/${place.id}`)}
				/>
			))}
			{list.length === 0 && (
				<Text className="text-center text-muted">
					Aucun lieu pour l’instant : tes séances se font avec l’exercice prévu.
				</Text>
			)}
			<Button onPress={() => router.push("/place-edit/new")}>
				<Plus size={16} color={colors.accentForeground} />
				<Button.Label>Ajouter un lieu</Button.Label>
			</Button>
		</Screen>
	);
}
