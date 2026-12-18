import { useLocalSearchParams, useRouter } from "expo-router";
import { Button } from "heroui-native";
import { AlertTriangle } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";

import { Chip } from "@/components/chip";
import { Text } from "@/components/ui/text";
import {
	blockedSlots,
	presetPlace,
	resolveDay,
	variantBadge,
} from "@/lib/equipment/resolve";
import { useLastPlaceId, usePlaces } from "@/lib/queries/places";
import { useProgram, usePrograms } from "@/lib/queries/programs";
import { useStartSession } from "@/lib/session/use-start-session";
import { useThemeColors } from "@/lib/theme";

// « Où es-tu ? » (ADR-0013): before a program day's session, one tap on the place, the last one used
// already picked. Each exercise shows the movement that place allows (the slot's own, else its first
// alternative possible there) and a slot nothing of which is possible is said before starting. The
// session can still change a movement by hand.
export default function SessionPlaceSheet() {
	const params = useLocalSearchParams<{ dayId: string; dayName: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const places = usePlaces();
	const lastPlaceId = useLastPlaceId();
	const programs = usePrograms();
	const startSession = useStartSession();
	const programId =
		(programs.data ?? []).find((program) =>
			program.program_days.some((day) => day.id === params.dayId),
		)?.id ?? null;
	const program = useProgram(programId);

	// undefined until the user taps: the preset follows the queries as they load
	const [picked, setPicked] = useState<string | null | undefined>(undefined);

	const list = places.data ?? [];
	const placeId =
		picked !== undefined
			? picked
			: (presetPlace(list, lastPlaceId.data ?? null)?.id ?? null);
	const place = list.find((item) => item.id === placeId) ?? null;
	const slots =
		program.data?.program_days.find((day) => day.id === params.dayId)?.slots ??
		[];
	const choices = resolveDay(slots, place);
	const blocked = blockedSlots(slots, choices);

	const begin = () =>
		startSession.start(
			{ id: params.dayId, name: params.dayName },
			{ placeId, onStarted: () => router.back() },
		);

	const confirm = () => {
		if (blocked.length === 0) return begin();
		Alert.alert(
			"Certains exercices ne sont pas possibles ici",
			`${blocked.join(", ")} : ni l’exercice prévu ni ses alternatives ne se font avec le matériel de ${place?.name ?? "ce lieu"}. Tu pourras le passer pendant la séance.`,
			[
				{ text: "Annuler", style: "cancel" },
				{ text: "Commencer quand même", onPress: begin },
			],
		);
	};

	const isLoading = places.isLoading || programs.isLoading || program.isLoading;

	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="gap-4 p-5"
			contentInsetAdjustmentBehavior="automatic"
		>
			<View className="gap-1">
				<Text className="text-2xl font-semibold">Où es-tu ?</Text>
				<Text className="text-muted">{params.dayName}</Text>
			</View>
			{isLoading ? (
				<ActivityIndicator color={colors.mutedForeground} />
			) : (
				<>
					<View className="flex-row flex-wrap gap-2">
						{list.map((item) => (
							<Chip
								key={item.id}
								label={item.name}
								isSelected={item.id === placeId}
								onPress={() => setPicked(item.id)}
							/>
						))}
						<Chip
							label="Sans lieu"
							isSelected={placeId === null}
							onPress={() => setPicked(null)}
						/>
					</View>
					{slots.length > 0 && (
						<View className="gap-2 rounded-card bg-surface p-4">
							{slots.map((slot, i) => {
								const choice = choices[i];
								const movement =
									[slot.movement, ...slot.alternatives.map((a) => a.movement)].find(
										(m) => m.id === choice.movementId,
									) ?? null;
								return (
									<View
										key={slot.id}
										className="flex-row items-center justify-between gap-3"
									>
										<Text
											className={
												movement ? "flex-1" : "flex-1 text-muted line-through"
											}
											numberOfLines={2}
										>
											{movement?.name ?? slot.movement.name}
										</Text>
										{choice.isVariant && place && (
											<View className="rounded-full bg-accent-soft px-2 py-0.5">
												<Text className="text-xs font-medium text-accent-soft-foreground">
													{variantBadge(place.name)}
												</Text>
											</View>
										)}
										{!movement && (
											<AlertTriangle size={16} color={colors.warning} />
										)}
									</View>
								);
							})}
						</View>
					)}
					{blocked.length > 0 && (
						<View className="flex-row gap-2 rounded-card bg-warning-soft p-3">
							<AlertTriangle size={18} color={colors.warning} />
							<Text className="flex-1 text-sm text-warning-soft-foreground">
								Pas de variante possible ici pour : {blocked.join(", ")}.
							</Text>
						</View>
					)}
				</>
			)}
			<Button
				isDisabled={isLoading || startSession.isPending}
				onPress={confirm}
			>
				{startSession.isPending && (
					<ActivityIndicator size="small" color={colors.accentForeground} />
				)}
				<Button.Label>Commencer</Button.Label>
			</Button>
		</ScrollView>
	);
}
