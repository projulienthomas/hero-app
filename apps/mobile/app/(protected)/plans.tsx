import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { ArchiveRestore, Pencil, Plus } from "lucide-react-native";
import { Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { GoalRow } from "@/components/goal-row";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { goalCelebration } from "@/lib/motivation/milestones";
import { dayKeyOf } from "@/lib/journal/dates";
import { plural } from "@/lib/pathway/explain";
import { currentPlans } from "@/lib/plan/resolve";
import {
	usePlanGoals,
	useSetActivePlan,
	useSetGoalAchieved,
	useUpdatePlan,
} from "@/lib/queries/plans";
import { useProfile } from "@/lib/queries/profile";
import { useThemeColors } from "@/lib/theme";

// "2 programmes · 1 parcours et 2 pistes · 4 indicateurs"
function contentsText(view: {
	programs: unknown[];
	mainPathway: unknown;
	tracks: unknown[];
	indicators: unknown[];
}) {
	const pathways = view.mainPathway
		? view.tracks.length > 0
			? `1 parcours et ${plural(view.tracks.length, "piste")}`
			: "1 parcours"
		: null;
	return [
		view.programs.length > 0 ? plural(view.programs.length, "programme") : null,
		pathways,
		view.indicators.length > 0
			? plural(view.indicators.length, "indicateur")
			: null,
	]
		.filter(Boolean)
		.join(" · ");
}

// The active plan and its goals, short, medium and long term, each with where it stands: the macro
// view. The plan followed is picked here; programs, pathways and indicators are put in a plan from
// its edit screen.
export default function PlansScreen() {
	const router = useRouter();
	const colors = useThemeColors();
	const today = dayKeyOf(new Date());
	const profile = useProfile();
	const data = usePlanGoals(today);
	const setActive = useSetActivePlan();
	const setAchieved = useSetGoalAchieved();
	const updatePlan = useUpdatePlan();

	const view = data.view;
	const current = currentPlans(data.plans);
	const archived = data.plans.filter((plan) => plan.archived_at !== null);

	const achieve = (id: string, title: string) =>
		Alert.alert(
			`« ${title} » est atteint ?`,
			"Il reste dans la liste, coché. Tu peux revenir dessus depuis l’objectif.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "C’est atteint",
					onPress: () =>
						setAchieved.mutate(
							{ id, achievedAt: new Date().toISOString() },
							{
								// A goal achieved is a milestone, celebrated soberly
								onSuccess: () => {
									Haptics.notificationAsync(
										Haptics.NotificationFeedbackType.Success,
									);
									const alert = goalCelebration(title);
									Alert.alert(alert.title, alert.message);
								},
								onError: (error) =>
									Alert.alert(
										"Erreur",
										errorMessage(error, "Impossible d’enregistrer."),
									),
							},
						),
				},
			],
		);

	const pick = (planId: string) => {
		if (!profile.data || planId === view.id) return;
		setActive.mutate(
			{ userId: profile.data.id, planId },
			{
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible de changer de plan."),
					),
			},
		);
	};

	return (
		<Screen
			contentContainerClassName="gap-6"
			state={{
				isLoading: data.isLoading,
				error:
					!!data.error &&
					errorMessage(data.error, "Impossible de charger le plan."),
				onRetry: () => data.refetch(),
			}}
		>
			{view.synthetic ? (
				<View className="gap-3 rounded-2xl bg-surface p-4">
					<Text className="text-lg font-semibold">Mon plan</Text>
					<Text className="text-muted">
						Un plan rassemble ce que tu suis en ce moment : tes programmes, tes
						parcours, tes indicateurs, et tes objectifs à court, moyen et long
						terme.
					</Text>
					<Button onPress={() => router.push("/plan-edit/new")}>
						<Plus size={16} color={colors.accentForeground} />
						<Button.Label>Créer mon plan</Button.Label>
					</Button>
				</View>
			) : (
				<>
					<View className="gap-2 rounded-2xl bg-surface p-4">
						<Text className="text-xs font-medium uppercase text-muted">
							Plan suivi
						</Text>
						<Text className="text-xl font-semibold">{view.name}</Text>
						{view.note && <Text className="text-muted">{view.note}</Text>}
						<Text className="text-sm text-muted">
							{contentsText(view) || "Rien dans ce plan pour l’instant"}
						</Text>
						<Button
							size="sm"
							variant="secondary"
							className="self-start"
							onPress={() => router.push(`/plan-edit/${view.id}`)}
						>
							<Pencil size={14} color={colors.foreground} />
							<Button.Label>Modifier le plan</Button.Label>
						</Button>
					</View>

					{data.horizons.map((group) => (
						<View key={group.horizon} className="gap-1">
							<View className="flex-row items-baseline justify-between px-1">
								<Text className="text-lg font-semibold">{group.label}</Text>
								<Text className="text-sm text-muted">{group.text}</Text>
							</View>
							<View className="rounded-2xl bg-surface px-4">
								{group.goals.map((result) => (
									<GoalRow
										key={result.goal.id}
										result={result}
										isPending={setAchieved.isPending}
										onPress={() => router.push(`/goal-edit/${result.goal.id}`)}
										onAchieve={() => achieve(result.goal.id, result.goal.title)}
									/>
								))}
								<Button
									variant="ghost"
									className="my-2 self-start"
									onPress={() =>
										router.push({
											pathname: "/goal-edit/[id]",
											params: { id: "new", horizon: group.horizon },
										})
									}
								>
									<Plus size={16} color={colors.foreground} />
									<Button.Label>Ajouter un objectif</Button.Label>
								</Button>
							</View>
						</View>
					))}
				</>
			)}

			{current.length > 1 && (
				<View className="gap-2">
					<Text className="px-1 text-sm font-medium text-muted">
						Plan suivi
					</Text>
					<View className="flex-row flex-wrap gap-2">
						{current.map((plan) => (
							<Chip
								key={plan.id}
								label={plan.name}
								isSelected={plan.id === view.id}
								onPress={() => pick(plan.id)}
							/>
						))}
					</View>
					<Text className="text-sm text-muted">
						L’app montre le plan suivi ; les autres gardent leurs objectifs et
						leur historique.
					</Text>
				</View>
			)}

			{!view.synthetic && (
				<Button
					variant="secondary"
					onPress={() => router.push("/plan-edit/new")}
				>
					<Plus size={16} color={colors.foreground} />
					<Button.Label>Nouveau plan</Button.Label>
				</Button>
			)}

			{archived.length > 0 && (
				<View className="gap-2">
					<Text className="px-1 text-sm font-medium text-muted">Archivés</Text>
					{archived.map((plan) => (
						<View
							key={plan.id}
							className="flex-row items-center justify-between rounded-xl bg-surface px-4 py-3"
						>
							<Text className="flex-1">{plan.name}</Text>
							<Button
								size="sm"
								variant="ghost"
								onPress={() =>
									updatePlan.mutate({
										id: plan.id,
										changes: { archived_at: null },
									})
								}
							>
								<ArchiveRestore size={14} color={colors.foreground} />
								<Button.Label>Désarchiver</Button.Label>
							</Button>
						</View>
					))}
				</View>
			)}
		</Screen>
	);
}
