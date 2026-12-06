import { type Href, useRouter } from "expo-router";
import { ListGroup, Separator } from "heroui-native";
import {
	BarChart3,
	Bell,
	ClipboardList,
	Dumbbell,
	FileDown,
	FileJson,
	FileSpreadsheet,
	Info,
	LineChart,
	LogOut,
	type LucideIcon,
	MessageSquare,
	Route,
	SlidersHorizontal,
	Timer,
	Trophy,
	UserRound,
} from "lucide-react-native";
import { Fragment, type ReactNode } from "react";
import { Alert, ScrollView, View } from "react-native";

import { SCREEN_CONTENT } from "@/components/screen";
import { SettingsAppearance } from "@/components/settings-appearance";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";
import { hasUnsent } from "@/lib/session/draft";
import { loadActiveDraft } from "@/lib/session/draft-storage";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Link = {
	label: string;
	description?: string;
	icon: LucideIcon;
	href: Href;
};

const TRAINING: Link[] = [
	{ label: "Programme", icon: ClipboardList, href: "/program" },
	{ label: "Mes exercices", icon: Dumbbell, href: "/exercise-types" },
	{ label: "Parcours", icon: Route, href: "/pathways" },
	{ label: "Statistiques", icon: BarChart3, href: "/stats" },
	{ label: "Trophées", icon: Trophy, href: "/trophy" },
	{ label: "Minuteur", icon: Timer, href: "/timer" },
];

const JOURNAL: Link[] = [
	{ label: "Indicateurs", icon: SlidersHorizontal, href: "/indicators" },
	{ label: "Courbes", icon: LineChart, href: "/journal-charts" },
	{ label: "Rappels", icon: Bell, href: "/reminders" },
];

const DATA: Link[] = [
	{
		label: "Exporter mes données",
		description: "JSON complet ou CSV du journal",
		icon: FileDown,
		href: "/export",
	},
	{
		label: "Importer un parcours",
		description: "Fichier JSON : parcours, programmes, indicateurs",
		icon: FileJson,
		href: "/import",
	},
	{
		label: "Importer un journal",
		description: "Fichier CSV : les valeurs du journal",
		icon: FileSpreadsheet,
		href: "/import-journal",
	},
];

const ACCOUNT_BEFORE_APPEARANCE: Link[] = [
	{ label: "Profil", icon: UserRound, href: "/informations" },
];

const ACCOUNT_AFTER_APPEARANCE: Link[] = [
	{ label: "Feedback", icon: MessageSquare, href: "/feedback" },
	{ label: "Crédits", icon: Info, href: "/credits" },
];

function Section(props: { title: string; children: ReactNode }) {
	return (
		<View className="gap-2">
			<Text className="px-1 text-sm font-medium text-muted">{props.title}</Text>
			<ListGroup>{props.children}</ListGroup>
		</View>
	);
}

function LinkRow(props: { link: Link }) {
	const router = useRouter();
	const colors = useThemeColors();
	const Icon = props.link.icon;
	return (
		<ListGroup.Item
			onPress={() => router.push(props.link.href)}
			accessibilityRole="button"
			className="active:opacity-70"
		>
			<ListGroup.ItemPrefix>
				<Icon size={20} color={colors.mutedForeground} />
			</ListGroup.ItemPrefix>
			<ListGroup.ItemContent>
				<ListGroup.ItemTitle>{props.link.label}</ListGroup.ItemTitle>
				{props.link.description && (
					<ListGroup.ItemDescription>
						{props.link.description}
					</ListGroup.ItemDescription>
				)}
			</ListGroup.ItemContent>
			<ListGroup.ItemSuffix />
		</ListGroup.Item>
	);
}

// Rows separated by a thin line
function LinkRows(props: { links: Link[] }) {
	return props.links.map((link, index) => (
		<Fragment key={link.label}>
			{index > 0 && <Separator className="mx-4" />}
			<LinkRow link={link} />
		</Fragment>
	));
}

export default function Settings() {
	const { signOut } = useAuth();
	const colors = useThemeColors();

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
			contentContainerClassName={cn("gap-6 p-4 pb-16", SCREEN_CONTENT)}
		>
			<Section title="Entraînement">
				<LinkRows links={TRAINING} />
			</Section>

			<Section title="Journal">
				<LinkRows links={JOURNAL} />
			</Section>

			<Section title="Données">
				<LinkRows links={DATA} />
			</Section>

			<Section title="Compte">
				<LinkRows links={ACCOUNT_BEFORE_APPEARANCE} />
				<Separator className="mx-4" />
				<SettingsAppearance />
				<Separator className="mx-4" />
				<LinkRows links={ACCOUNT_AFTER_APPEARANCE} />
				<Separator className="mx-4" />
				<ListGroup.Item
					onPress={confirmSignOut}
					accessibilityRole="button"
					className="active:opacity-70"
				>
					<ListGroup.ItemPrefix>
						<LogOut size={20} color={colors.destructive} />
					</ListGroup.ItemPrefix>
					<ListGroup.ItemContent>
						<Text className="text-base font-medium text-danger">
							Se déconnecter
						</Text>
					</ListGroup.ItemContent>
				</ListGroup.Item>
			</Section>
		</ScrollView>
	);
}
