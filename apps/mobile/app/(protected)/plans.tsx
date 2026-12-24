import { useRouter } from "expo-router";
import { ArchiveRestore, Pencil, Plus } from "lucide-react-native";
import { Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { GoalRow, useAchieveGoal } from "@/components/goal-row";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { plural } from "@/lib/pathway/explain";
import { currentPlans } from "@/lib/plan/resolve";
import {
	usePlanGoals,
	useSetActivePlan,
	useUpdatePlan,
} from "@/lib/queries/plans";
import { useProfile } from "@/lib/queries/profile";

// "2 programmes · 4 choses à noter"
function contentsText(view: { programs: unknown[]; indicators: unknown[] }) {
	return [
		view.programs.length > 0 ? plural(view.programs.length, "programme") : null,
		view.indicators.length > 0
			? plural(view.indicators.length, "chose à noter", "choses à noter")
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
	const today = dayKeyOf(new Date());
	const profile = useProfile();
	const data = usePlanGoals(today);
	const setActive = useSetActivePlan();
	const achieveGoal = useAchieveGoal();
	const updatePlan = useUpdatePlan();

	const view = data.view;
	const current = currentPlans(data.plans);
	const archived = data.plans.filter((plan) => plan.archived_at !== null);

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
				<View className="gap-3 rounded-card bg-surface p-4">
					<Text className="text-lg font-semibold">Mon plan</Text>
					<Text className="text-muted">
						Un plan rassemble tes programmes, ce que tu notes et tes objectifs.
					</Text>
					<Button onPress={() => router.push("/plan-edit/new")}>
						<Button.Icon icon={Plus} />
						<Button.Label>Créer mon plan</Button.Label>
					</Button>
				</View>
			) : (
				<>
					<View className="gap-2 rounded-card bg-surface p-4">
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
							<Button.Icon icon={Pencil} />
							<Button.Label>Modifier le plan</Button.Label>
						</Button>
					</View>

					{data.horizons
						.filter((group) => group.goals.length > 0)
						.map((group) => (
							<View key={group.horizon} className="gap-1">
								<View className="flex-row items-baseline justify-between px-1">
									<Text className="text-lg font-semibold">{group.label}</Text>
									<Text className="text-sm text-muted">{group.text}</Text>
								</View>
								<View className="rounded-card bg-surface px-4">
									{group.goals.map((result) => (
										<GoalRow
											key={result.goal.id}
											result={result}
											isPending={achieveGoal.isPending}
											onPress={() =>
												router.push(`/goal-edit/${result.goal.id}`)
											}
											onAchieve={() =>
												achieveGoal.confirm(result.goal.id, result.goal.title)
											}
										/>
									))}
								</View>
							</View>
						))}
					<Button
						variant="secondary"
						onPress={() => router.push("/goal-edit/new")}
					>
						<Button.Icon icon={Plus} />
						<Button.Label>Ajouter un objectif</Button.Label>
					</Button>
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
				<Button variant="ghost" onPress={() => router.push("/plan-edit/new")}>
					<Button.Icon icon={Plus} />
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
								<Button.Icon icon={ArchiveRestore} />
								<Button.Label>Désarchiver</Button.Label>
							</Button>
						</View>
					))}
				</View>
			)}
		</Screen>
	);
}
