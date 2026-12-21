import { AlertTriangle, ChevronDown, MapPin } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Chip } from "@/components/chip";
import { MovementThumbnail } from "@/components/movement-thumbnail";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { resolveDay } from "@/lib/equipment/resolve";
import { doseText } from "@/lib/program/dose-text";
import { approximateMinutes, outlineText } from "@/lib/session/session-text";
import type { GuidedSession } from "@/lib/session/use-guided-session";
import { useThemeColors } from "@/lib/theme";

/** The minutes the session takes, from its exercises as they are done today */
function minutesOf(guided: GuidedSession) {
	return approximateMinutes(
		guided.slots.map((slot) => {
			const step = guided.queue.find((item) => item.slotId === slot.id);
			const movement = (step && guided.movementOf(step)) ?? slot.movement;
			return {
				set_prescriptions: slot.set_prescriptions,
				rest_seconds: slot.rest_seconds,
				measure: movement.measure,
				unilateral: movement.unilateral,
			};
		}),
		{ rests: !guided.isQuick },
	);
}

// Where the session is done, already chosen: one line, that opens the other places in place. Nothing for
// a user without places.
export function SessionPlace(props: { guided: GuidedSession }) {
	const colors = useThemeColors();
	const [isOpen, setIsOpen] = useState(false);
	const guided = props.guided;
	if (!guided.canChoosePlace || guided.places.length === 0) return null;
	const choose = (id: string | null) => {
		guided.choosePlace(id);
		setIsOpen(false);
	};
	return (
		<View className="gap-2">
			<Pressable
				onPress={() => setIsOpen((open) => !open)}
				accessibilityRole="button"
				accessibilityLabel={`Lieu : ${guided.place?.name ?? "sans lieu"}`}
				accessibilityHint="Montre les autres lieux"
				accessibilityState={{ expanded: isOpen }}
				className="min-h-11 flex-row items-center gap-2 self-start active:opacity-60"
			>
				<MapPin size={18} color={colors.mutedForeground} />
				<Text className="text-muted">{guided.place?.name ?? "Sans lieu"}</Text>
				<ChevronDown size={16} color={colors.mutedForeground} />
			</Pressable>
			{isOpen && (
				<View className="flex-row flex-wrap gap-2">
					{guided.places.map((place) => (
						<Chip
							key={place.id}
							label={place.name}
							isSelected={place.id === guided.place?.id}
							onPress={() => choose(place.id)}
						/>
					))}
					<Chip
						label="Sans lieu"
						isSelected={guided.place === null}
						onPress={() => choose(null)}
					/>
				</View>
			)}
		</View>
	);
}

// What the session holds, before anything starts: how long, where, and each exercise with its dose. Leaving
// from here leaves no trace.
export function SessionPreview(props: { guided: GuidedSession }) {
	const colors = useThemeColors();
	const guided = props.guided;
	// The exercises nothing of which is possible with the place's equipment
	const blocked = resolveDay(guided.baseSlots, guided.place)
		.filter((choice) => choice.movementId === null)
		.map((choice) => choice.slotId);
	return (
		<View className="gap-5">
			<View className="gap-1">
				<Text className="text-3xl font-semibold" accessibilityRole="header">
					{guided.name}
				</Text>
				<Text className="text-muted">
					{outlineText(guided.slots.length, minutesOf(guided))}
				</Text>
				<SessionPlace guided={guided} />
			</View>
			<View className="gap-4 rounded-card bg-surface p-4">
				{guided.slots.map((slot) => {
					const step = guided.queue.find((item) => item.slotId === slot.id);
					const movement = (step && guided.movementOf(step)) ?? slot.movement;
					const isBlocked = blocked.includes(slot.id);
					return (
						<View key={slot.id} className="flex-row items-center gap-3">
							<MovementThumbnail movement={movement} />
							<View className="flex-1 gap-0.5">
								<Text className="font-medium">{movement.name}</Text>
								<Text className="text-sm text-muted">
									{doseText(slot.set_prescriptions, movement.measure, {
										unilateral: movement.unilateral,
									})}
								</Text>
								{isBlocked && (
									<View className="flex-row items-center gap-1.5">
										<AlertTriangle size={14} color={colors.warningText} />
										<Text className="flex-1 text-sm text-warning-text">
											Pas le matériel ici : tu pourras le passer.
										</Text>
									</View>
								)}
							</View>
						</View>
					);
				})}
			</View>
		</View>
	);
}

/** The shape of the preview, the first time its exercises are read on this phone */
export function SessionPreviewSkeleton(props: { name: string }) {
	return (
		<View className="gap-5" accessibilityLabel="Chargement de la séance">
			<View className="gap-2">
				<Text className="text-3xl font-semibold">{props.name}</Text>
				<View className="h-4 w-44 rounded-full bg-default" />
			</View>
			<View className="gap-4 rounded-card bg-surface p-4">
				{[0, 1, 2].map((row) => (
					<View key={row} className="flex-row items-center gap-3">
						<View className="h-12 w-12 rounded-md bg-default" />
						<View className="flex-1 gap-2">
							<View className="h-4 w-2/3 rounded-full bg-default" />
							<View className="h-3 w-1/3 rounded-full bg-default" />
						</View>
					</View>
				))}
			</View>
		</View>
	);
}

export function BeginButton(props: { guided: GuidedSession }) {
	return (
		<Button onPress={props.guided.begin}>
			<Button.Label>Commencer</Button.Label>
		</Button>
	);
}
