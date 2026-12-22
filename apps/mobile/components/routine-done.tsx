import * as Haptics from "expo-haptics";
import { Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { availabilityText, clockText } from "@/lib/pathway/cadence";
import { lookText } from "@/lib/session/routine-done";
import { useRoutineDone } from "@/lib/session/use-routine-done";

function TextAction(props: {
	label: string;
	accessibilityLabel: string;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityLabel={props.accessibilityLabel}
			className="min-h-11 justify-center active:opacity-60"
		>
			<Text className="text-muted">{props.label}</Text>
		</Pressable>
	);
}

// The one action of a program day, wherever it is listed. A routine already known is noted in one tap,
// after it was done, with nothing to open nor to close; it can be taken back. A new or changed one, or
// one with a watch rule holding, is opened first, and a guided session always is.
export function RoutineDone(props: { dayId: string }) {
	const routine = useRoutineDone(props.dayId);
	const { state, name } = routine;
	if (!state) return null;
	const { action, last } = state;
	const hint = action.kind === "look" ? lookText(action.reason) : null;

	return (
		<View className="gap-2">
			{last && (
				<View className="min-h-11 flex-row flex-wrap items-center gap-x-4">
					<Text accessibilityLiveRegion="polite">
						Fait à {clockText(new Date(last.at))}
					</Text>
					{last.canUndo && (
						<TextAction
							label="Annuler"
							accessibilityLabel={`Annuler ${name}, fait à ${clockText(new Date(last.at))}`}
							onPress={() => routine.undo(last.sessionId)}
						/>
					)}
				</View>
			)}
			{action.kind === "wait" && (
				<Text className="text-sm text-muted">
					Disponible {availabilityText(action.until, routine.now)}
				</Text>
			)}
			{action.kind === "confirm" && (
				<>
					<View className="gap-0.5">
						{routine.doses.map((item) => (
							<Text key={item.id} className="text-sm text-muted">
								{item.name} : {item.dose}
							</Text>
						))}
					</View>
					<Button
						onPress={() => {
							if (routine.confirm())
								Haptics.notificationAsync(
									Haptics.NotificationFeedbackType.Success,
								);
						}}
						accessibilityLabel={`Fait comme prévu, ${name}`}
					>
						<Button.Label>Fait comme prévu</Button.Label>
					</Button>
					<View className="items-center">
						<TextAction
							label="Voir ou faire autrement"
							accessibilityLabel={`Voir ${name} ou faire autrement`}
							onPress={routine.look}
						/>
					</View>
				</>
			)}
			{hint && <Text className="text-sm text-muted">{hint}</Text>}
			{action.kind === "look" && (
				<Button
					variant={action.reason === "watch" ? "secondary" : "primary"}
					onPress={routine.look}
					accessibilityLabel={`Voir la séance ${name}`}
				>
					<Button.Label>Voir la séance</Button.Label>
				</Button>
			)}
			{action.kind === "resume" && (
				<Button
					onPress={() => routine.resume(action.sessionId)}
					accessibilityLabel={`Reprendre ${name}`}
				>
					<Button.Label>Reprendre</Button.Label>
				</Button>
			)}
		</View>
	);
}
