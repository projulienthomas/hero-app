import { Host, Switch } from "@expo/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
	BellOff,
	CalendarCheck,
	NotebookPen,
	type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, View } from "react-native";

import { Screen, ScreenLoading } from "@/components/screen";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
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
		<View className="gap-3 rounded-card bg-surface p-4">
			<View className="flex-row items-center gap-3">
				<props.icon size={28} strokeWidth={1.3} color={colors.foreground} />
				<Text className="flex-1 text-lg font-semibold">{props.title}</Text>
				<Host matchContents>
					<Switch value={props.enabled} onValueChange={props.onToggle} />
				</Host>
			</View>
			<Text className="text-sm text-muted">{props.description}</Text>
			{props.enabled && (
				<TimeField
					label="Heure"
					value={props.time}
					disabled={props.disabled}
					onChange={props.onTime}
				/>
			)}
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
			<Screen>
				<View className="gap-3 rounded-card bg-surface p-4">
					<BellOff size={28} strokeWidth={1.3} color={themeColors.foreground} />
					<Text className="text-lg font-semibold">
						Une mise à jour est nécessaire
					</Text>
					<Text className="text-sm text-muted">
						Cette version de l’app ne sait pas encore programmer de rappels.
						Installe la dernière version, puis reviens ici.
					</Text>
				</View>
			</Screen>
		);
	}

	if (!settings.data) {
		return <ScreenLoading />;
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
		<Screen contentContainerClassName="gap-4">
			{denied && (
				<View className="gap-3 rounded-card bg-surface p-4">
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
				description="Quand une séance est prévue et pas encore faite."
				enabled={current.sessions.enabled}
				time={current.sessions}
				disabled={asking}
				onToggle={(enabled) => toggle("sessions", enabled)}
				onTime={(time) => setTime("sessions", time)}
			/>

			<ReminderCard
				icon={NotebookPen}
				title="Journal du soir"
				description="Quand le journal du jour n’est pas complet."
				enabled={current.journal.enabled}
				time={current.journal}
				disabled={asking}
				onToggle={(enabled) => toggle("journal", enabled)}
				onTime={(time) => setTime("journal", time)}
			/>

			<Text className="text-sm text-muted">
				Ils restent sur ce téléphone et s’arrêtent si tu n’ouvres pas l’app
				pendant {PLANNED_DAYS} jours.
			</Text>
		</Screen>
	);
}
