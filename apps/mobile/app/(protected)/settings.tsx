import { type Href, useRouter } from "expo-router";
import { ListGroup, Separator } from "heroui-native";
import {
	Bell,
	Dumbbell,
	LogOut,
	type LucideIcon,
	MapPin,
	MessageSquare,
	SlidersHorizontal,
	Timer,
	UserRound,
	Wrench,
} from "lucide-react-native";
import { Alert } from "react-native";

import { Screen } from "@/components/screen";
import { SettingsAppearance } from "@/components/settings-appearance";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";
import { usePlaces } from "@/lib/queries/places";
import { useProfile } from "@/lib/queries/profile";
import { useReminderSettings } from "@/lib/queries/reminders";
import { remindersText } from "@/lib/reminders/plan";
import { hasUnsent } from "@/lib/session/draft";
import { loadActiveDraft } from "@/lib/session/draft-storage";
import { useThemeColors } from "@/lib/theme";

function LinkRow(props: {
	label: string;
	/** Where the setting stands, or what is behind the row */
	description?: string | null;
	icon: LucideIcon;
	href: Href;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<ListGroup.Item
			onPress={() => router.push(props.href)}
			accessibilityRole="button"
			className="active:opacity-70"
		>
			<ListGroup.ItemPrefix>
				<Icon size={22} color={colors.foreground} />
			</ListGroup.ItemPrefix>
			<ListGroup.ItemContent>
				<ListGroup.ItemTitle>{props.label}</ListGroup.ItemTitle>
				{props.description ? (
					<ListGroup.ItemDescription>
						{props.description}
					</ListGroup.ItemDescription>
				) : null}
			</ListGroup.ItemContent>
			<ListGroup.ItemSuffix />
		</ListGroup.Item>
	);
}

const Line = () => <Separator className="mx-4" />;

// « Réglages », pushed from the gear of Aujourd’hui, on one screen: what is set often with its current
// value, what the user made (exercises, indicators), then the rest behind « Avancé »
// (settings-advanced.tsx). Curves, statistics and trophies are in Progrès.
export default function Settings() {
	const { session, signOut } = useAuth();
	const colors = useThemeColors();
	const profile = useProfile();
	const reminders = useReminderSettings();
	const places = usePlaces();

	const name = [profile.data?.first_name, profile.data?.last_name]
		.filter(Boolean)
		.join(" ");
	const email = profile.data?.email ?? session?.user.email;
	const placeNames = (places.data ?? []).map((place) => place.name).join(", ");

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
		<Screen contentContainerClassName="gap-5">
			<ListGroup>
				<LinkRow
					label={name || "Mon profil"}
					description={email}
					icon={UserRound}
					href="/profile"
				/>
			</ListGroup>

			<ListGroup>
				<LinkRow
					label="Rappels"
					description={reminders.data && remindersText(reminders.data)}
					icon={Bell}
					href="/reminders"
				/>
				<Line />
				<LinkRow
					label="Lieux et matériel"
					description={places.data && (placeNames || "Aucun lieu")}
					icon={MapPin}
					href="/places"
				/>
				<Line />
				<SettingsAppearance />
			</ListGroup>

			<ListGroup>
				<LinkRow
					label="Ce que je note"
					icon={SlidersHorizontal}
					href="/indicators"
				/>
				<Line />
				<LinkRow label="Mes exercices" icon={Dumbbell} href="/movements" />
				<Line />
				<LinkRow label="Minuteur" icon={Timer} href="/timer" />
			</ListGroup>

			<ListGroup>
				<LinkRow
					label="Donner mon avis"
					icon={MessageSquare}
					href="/feedback"
				/>
				<Line />
				<LinkRow
					label="Avancé"
					description="Importer, exporter, crédits"
					icon={Wrench}
					href="/settings-advanced"
				/>
				<Line />
				<ListGroup.Item
					onPress={confirmSignOut}
					accessibilityRole="button"
					className="active:opacity-70"
				>
					<ListGroup.ItemPrefix>
						<LogOut size={22} color={colors.destructive} />
					</ListGroup.ItemPrefix>
					<ListGroup.ItemContent>
						<Text className="text-base font-medium text-danger">
							Se déconnecter
						</Text>
					</ListGroup.ItemContent>
				</ListGroup.Item>
			</ListGroup>
		</Screen>
	);
}
