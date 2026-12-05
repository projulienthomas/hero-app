import {
	Activity,
	BarChart3,
	Bell,
	FileDown,
	FileUp,
	Info,
	LogOut,
	LucidePencilRuler,
	Route,
	Sheet,
	Star,
	Timer,
	Trophy,
	UserCog,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";
import { hasUnsent } from "@/lib/session/draft";
import { loadActiveDraft } from "@/lib/session/draft-storage";
import { useColorScheme } from "@/lib/useColorScheme";
import { useRouter } from "expo-router";
import FeedbackModal from "../feedback-modal";

export default function Settings() {
	const { signOut } = useAuth();
	const router = useRouter();
	const { isDarkColorScheme } = useColorScheme();
	const [feedbackModalVisible, setFeedbackModalVisible] = useState(false);

	const iconColor = isDarkColorScheme ? "#9ca3af" : "#52525b"; // gray-400 : zinc-600

	// Signing out drops the guided session draft (ADR-0002): unsent sets would be lost
	const confirmSignOut = async () => {
		const draft = await loadActiveDraft();
		if (!draft || !hasUnsent(draft)) {
			await signOut();
			return;
		}
		Alert.alert(
			"Se déconnecter ?",
			"Des séries de la séance en cours n'ont pas encore été envoyées : elles seront perdues.",
			[
				{ text: "Annuler", style: "cancel" },
				{ text: "Se déconnecter", style: "destructive", onPress: signOut },
			],
		);
	};

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="flex-grow justify-center gap-4 p-4"
		>
			<View className="flex-row flex-wrap">
				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/exercise-types")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<LucidePencilRuler
								size={32}
								strokeWidth={1.1}
								color={iconColor}
							/>
							<Text>Mes exercices</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/stats")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<BarChart3 size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Stats</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/trophy")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Trophy size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Trophées</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/timer")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Timer size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Timer</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/informations")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<UserCog size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Informations</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/program")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Activity size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Programme</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/pathways")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Route size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Parcours</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						onPress={() => setFeedbackModalVisible(true)}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Star size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Feedback</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/export")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<FileDown size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Exporter mes données</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/import")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<FileUp size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Importer un parcours</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/import-journal")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Sheet size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Importer un journal</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/reminders")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Bell size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Rappels</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pr-1 pb-2">
					<Pressable
						onPress={() => router.push("/(protected)/credits")}
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
					>
						<View className="flex flex-col items-center gap-1">
							<Info size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Crédits</Text>
						</View>
					</Pressable>
				</View>

				<View className="w-1/2 pl-1 pb-2">
					<Pressable
						className="h-32 rounded-md border flex items-center justify-center border-border bg-background"
						onPress={confirmSignOut}
					>
						<View className="flex flex-col items-center gap-1">
							<LogOut size={32} strokeWidth={1.1} color={iconColor} />
							<Text>Déconnexion</Text>
						</View>
					</Pressable>
				</View>
			</View>

			<FeedbackModal
				visible={feedbackModalVisible}
				onClose={() => setFeedbackModalVisible(false)}
			/>
		</ScrollView>
	);
}
