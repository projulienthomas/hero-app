import { Host, Switch } from "@expo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native";
import {
	BellOff,
	CalendarCheck,
	NotebookPen,
	type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";

import { SafeAreaView } from "@/components/safe-area-view";
import { TimeField } from "@/components/time-field";
import { Text } from "@/components/ui/text";
import {
	notificationsAvailable,
	openNotificationSettings,
	requestNotificationPermission,
} from "@/lib/notifications";
import { queryKeys } from "@/lib/queries/client";
import {
	useNotificationPermission,
	useReminderSettings,
	useSaveReminderSettings,
} from "@/lib/queries/reminders";
import {
	PLANNED_DAYS,
	type ReminderKind,
	type ReminderTime,
} from "@/lib/reminders/plan";
import { useThemeColors } from "@/lib/theme";

function ReminderCard(props: {
	icon: LucideIcon;
	title: string;
	description: string;
	enabled: boolean;
	time: ReminderTime;
	disabled: boolean;
	onToggle: (enabled: boolean) => void;
	onTime: (time: ReminderTime) => void;
}) {
	const colors = useThemeColors();
	return (
		<View className="gap-3 rounded-xl border border-border bg-surface p-4">
			<View className="flex-row items-center gap-3">
				<props.icon size={28} strokeWidth={1.3} color={colors.foreground} />
				<Text className="flex-1 text-lg font-semibold">{props.title}</Text>
				<Host matchContents>
					<Switch value={props.enabled} onValueChange={props.onToggle} />
				</Host>
			</View>
			<Text className="text-sm text-muted">{props.description}</Text>
			<TimeField
				label="Heure"
				value={props.time}
				disabled={!props.enabled || props.disabled}
				onChange={props.onTime}
			/>
		</View>
	);
}

// Reminders of this device: the sessions due today and the evening journal. Off until turned on; the
// system permission is asked only then (ADR-0005).
export default function Reminders() {
	const themeColors = useThemeColors();
	const queryClient = useQueryClient();
	const settings = useReminderSettings();
	const permission = useNotificationPermission();
	const save = useSaveReminderSettings();
	const [asking, setAsking] = useState(false);

	if (!notificationsAvailable()) {
		return (
			<SafeAreaView className="flex-1 bg-background" edges={["bottom"]}>
				<View className="m-4 gap-3 rounded-xl border border-border bg-surface p-4">
					<BellOff size={28} strokeWidth={1.3} color={themeColors.foreground} />
					<Text className="text-lg font-semibold">
						Une mise à jour est nécessaire
					</Text>
					<Text className="text-sm text-muted">
						Cette version de l’app ne sait pas encore programmer de rappels.
						Installe la dernière version, puis reviens ici.
					</Text>
				</View>
			</SafeAreaView>
		);
	}

	if (!settings.data) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<ActivityIndicator color={themeColors.mutedForeground} />
			</View>
		);
	}
	const current = settings.data;
	const denied = permission.data === "denied";
	const anyEnabled = current.sessions.enabled || current.journal.enabled;

	const showDenied = () =>
		Alert.alert(
			"Notifications désactivées",
			"Pour recevoir des rappels, autorise les notifications de Hero App dans les réglages de ton téléphone.",
			[
				{ text: "Plus tard", style: "cancel" },
				{
					text: "Ouvrir les réglages",
					onPress: () => {
						openNotificationSettings();
					},
				},
			],
		);

	const toggle = async (kind: ReminderKind, enabled: boolean) => {
		if (asking) return;
		if (enabled) {
			// The permission is asked here only, the first time a reminder is turned on
			setAsking(true);
			const granted = await requestNotificationPermission().catch(() => false);
			setAsking(false);
			queryClient.invalidateQueries({
				queryKey: queryKeys.notificationPermission,
			});
			if (!granted) {
				showDenied();
				return;
			}
		}
		save.mutate({ ...current, [kind]: { ...current[kind], enabled } });
	};

	const setTime = (kind: ReminderKind, time: ReminderTime) =>
		save.mutate({ ...current, [kind]: { ...current[kind], ...time } });

	return (
		<SafeAreaView className="flex-1 bg-background" edges={["bottom"]}>
			<ScrollView
				className="flex-1"
				contentContainerClassName="gap-4 p-4 pb-16"
			>
				<Text className="text-muted">
					Un rappel discret, seulement les jours où il y a quelque chose à
					faire. Rien n’est envoyé si c’est déjà fait.
				</Text>

				{denied && (
					<View className="gap-3 rounded-xl border border-border bg-surface p-4">
						<Text className="font-semibold">Notifications désactivées</Text>
						<Text className="text-sm text-muted">
							{anyEnabled
								? "Tes rappels sont réglés, mais ton téléphone bloque les notifications de Hero App : aucun ne s’affichera."
								: "Ton téléphone bloque les notifications de Hero App. Autorise-les dans ses réglages pour activer un rappel."}
						</Text>
						<Button variant="secondary" onPress={openNotificationSettings}>
							<Button.Label>Ouvrir les réglages</Button.Label>
						</Button>
					</View>
				)}

				<ReminderCard
					icon={CalendarCheck}
					title="Séances du jour"
					description="Les jours où une séance est prévue selon la cadence de tes jours de programme, et tant qu’elle n’est pas faite."
					enabled={current.sessions.enabled}
					time={current.sessions}
					disabled={asking}
					onToggle={(enabled) => toggle("sessions", enabled)}
					onTime={(time) => setTime("sessions", time)}
				/>

				<ReminderCard
					icon={NotebookPen}
					title="Journal du soir"
					description="Si le journal du jour n’est pas encore complet."
					enabled={current.journal.enabled}
					time={current.journal}
					disabled={asking}
					onToggle={(enabled) => toggle("journal", enabled)}
					onTime={(time) => setTime("journal", time)}
				/>

				<Text className="text-sm text-muted">
					Les rappels restent sur ce téléphone. Ils sont préparés pour les{" "}
					{PLANNED_DAYS} prochains jours et mis à jour à chaque ouverture de
					l’app : sans ouverture pendant une semaine, ils s’arrêtent
					d’eux-mêmes.
				</Text>
			</ScrollView>
		</SafeAreaView>
	);
}
