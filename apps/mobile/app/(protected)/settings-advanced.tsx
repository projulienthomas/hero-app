import { Stack, useRouter } from "expo-router";
import { View } from "react-native";

import { LinkRow } from "@/components/fold-row";
import { Screen } from "@/components/screen";
import { SectionTitle } from "@/components/section-title";

// Réglages → Avancé: the files (export, import) and the credits, rarely opened
export default function SettingsAdvanced() {
	const router = useRouter();
	return (
		<Screen contentContainerClassName="gap-6">
			<Stack.Screen options={{ headerTitle: "Avancé" }} />
			<View className="gap-2">
				<SectionTitle title="Mes données" />
				<View className="rounded-card bg-surface px-4">
					<LinkRow
						title="Exporter mes données"
						summary="Un fichier avec tout, ou un tableau du journal"
						isFirst
						onPress={() => router.push("/export")}
					/>
					<LinkRow
						title="Importer un programme"
						summary="Fichier JSON : un programme ou un export complet"
						onPress={() => router.push("/import")}
					/>
					<LinkRow
						title="Importer un journal"
						summary="Fichier CSV, d’un tableur ou de l’app"
						onPress={() => router.push("/import-journal")}
					/>
				</View>
			</View>
			<View className="gap-2">
				<SectionTitle title="À propos" />
				<View className="rounded-card bg-surface px-4">
					<LinkRow
						title="Crédits"
						isFirst
						onPress={() => router.push("/credits")}
					/>
				</View>
			</View>
		</Screen>
	);
}
