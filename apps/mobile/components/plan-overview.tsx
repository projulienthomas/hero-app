import { type Href, useRouter } from "expo-router";
import { Button } from "heroui-native";
import {
	ChevronRight,
	ClipboardList,
	Plus,
	Route,
	Target,
	type LucideIcon,
} from "lucide-react-native";
import { Pressable, View } from "react-native";

import { GoalRow, useAchieveGoal } from "@/components/goal-row";
import { SectionLabel } from "@/components/home-section";
import {
	positionText,
	type PathwayWithOverview,
} from "@/components/pathway-summary";
import { PathwayTimeline, StageDots } from "@/components/pathway-timeline";
import { Text } from "@/components/ui/text";
import type { HorizonSummary } from "@/lib/goals/evaluate";
import { RULES_NOTICE } from "@/lib/pathway/explain";
import {
	criteriaCountText,
	friezeSteps,
	headlineGoal,
	stageDayText,
} from "@/lib/plan/plan-tab";
import type { PlanView } from "@/lib/plan/resolve";
import type { Indicator } from "@/lib/journal/indicators";
import type {
	GoalRow as Goal,
	PathwayDetail,
	ProgramListItem,
} from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Props = {
	view: PlanView<ProgramListItem, PathwayDetail, Indicator, Goal>;
	horizons: HorizonSummary<Goal>[];
	main: PathwayWithOverview | null;
	tracks: PathwayWithOverview[];
};

/** Where a pathway opens: its current stage, else the pathway */
const hrefOf = (item: PathwayWithOverview): Href =>
	item.overview.state.stageId
		? `/stage/${item.overview.state.stageId}`
		: `/pathway/${item.pathway.id}`;

/** « Jour 12 / ~28 j · 3/5 critères » for a pathway's current stage, else where it stands */
function stageLine(item: PathwayWithOverview): string {
	const state = item.overview.state;
	if (state.status !== "active") return positionText(item);
	const stage = item.pathway.stages.find((s) => s.id === state.stageId);
	const evaluation = item.overview.evaluation;
	return (
		[
			stageDayText(state.daysInStage, stage?.expected_days ?? null),
			evaluation ? criteriaCountText(evaluation.met, evaluation.total) : null,
		]
			.filter(Boolean)
			.join(" · ") || positionText(item)
	);
}

function LinkRow(props: {
	icon: LucideIcon;
	label: string;
	isFirst: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.icon;
	return (
		<Pressable
			onPress={props.onPress}
			accessibilityRole="button"
			className={cn(
				"min-h-14 flex-row items-center gap-3 py-3 active:opacity-70",
				!props.isFirst && "border-t border-border",
			)}
		>
			<Icon size={22} color={colors.foreground} />
			<Text className="flex-1 text-base">{props.label}</Text>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The main pathway as a frieze: the bar of its stages, the current one with its day and criteria,
// then every stage in order; a stage opens its detail
function MainPathway(props: { item: PathwayWithOverview }) {
	const router = useRouter();
	const colors = useThemeColors();
	const item = props.item;
	const steps = friezeSteps(item.overview.segments);
	const state = item.overview.state;

	return (
		<View className="gap-2">
			<SectionLabel
				label="Parcours"
				link={{
					label: "Tout voir",
					hint: "Ouvre le parcours",
					onPress: () => router.push(`/pathway/${item.pathway.id}`),
				}}
			/>
			<View className="gap-3 rounded-card bg-surface p-4">
				<Pressable
					onPress={() => router.push(hrefOf(item))}
					accessibilityRole="button"
					accessibilityHint="Ouvre l’étape en cours"
					className="gap-1 active:opacity-70"
				>
					<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
						{item.pathway.name}
					</Text>
					<Text className="text-xl font-semibold">
						{state.status === "active"
							? (state.stageName ?? "Étape supprimée")
							: positionText(item)}
					</Text>
					<Text className="text-sm text-muted">{stageLine(item)}</Text>
				</Pressable>
				{steps.length > 0 && (
					<PathwayTimeline segments={item.overview.segments} />
				)}
				<View>
					{steps.map((step, index) => (
						<Pressable
							key={step.id}
							onPress={() => router.push(`/stage/${step.id}`)}
							accessibilityRole="button"
							accessibilityLabel={`Étape ${step.number}, ${step.name}${step.state === "current" ? ", en cours" : ""}`}
							className={cn(
								"flex-row items-center gap-3 py-2 active:opacity-70",
								index > 0 && "border-t border-border",
							)}
						>
							<View
								className={cn(
									"h-6 w-6 items-center justify-center rounded-full",
									step.state === "past" && "bg-accent",
									step.state === "current" &&
										"border-2 border-accent bg-accent-soft",
									step.state === "upcoming" && "border border-border",
									step.state === "skipped" && "bg-default",
								)}
							>
								<Text
									className={cn(
										"text-xs font-semibold",
										step.state === "past"
											? "text-accent-foreground"
											: "text-foreground",
									)}
									maxFontSizeMultiplier={1.2}
								>
									{step.number}
								</Text>
							</View>
							<Text
								className={cn(
									"flex-1 text-base",
									step.state === "current" ? "font-semibold" : "text-muted",
								)}
								numberOfLines={1}
							>
								{step.name}
							</Text>
							<ChevronRight size={16} color={colors.mutedForeground} />
						</Pressable>
					))}
				</View>
			</View>
		</View>
	);
}

// A parallel track in a compact card: its name, its stages as dots, its current stage in one line
function TrackCard(props: { item: PathwayWithOverview }) {
	const router = useRouter();
	const colors = useThemeColors();
	const item = props.item;
	const state = item.overview.state;
	return (
		<Pressable
			onPress={() => router.push(hrefOf(item))}
			accessibilityRole="button"
			accessibilityLabel={`${item.pathway.name}, ${stageLine(item)}`}
			className="flex-row items-center gap-3 rounded-card bg-surface p-4 active:opacity-70"
		>
			<View className="flex-1 gap-1">
				<Text className="text-base font-medium">{item.pathway.name}</Text>
				{state.status === "active" && state.stageName && (
					<Text className="text-sm">{state.stageName}</Text>
				)}
				<Text className="text-sm text-muted">{stageLine(item)}</Text>
				<StageDots segments={item.overview.segments} />
			</View>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The « Vue globale » of Mon plan: the plan with its long-term goal, the frieze of its main pathway,
// its tracks, its goals by term and the watch rules the user wrote, then the links to edit them
export function PlanOverview(props: Props) {
	const router = useRouter();
	const colors = useThemeColors();
	const achieveGoal = useAchieveGoal();
	const view = props.view;
	const headline = headlineGoal(view.goals);
	const followed = [props.main, ...props.tracks].filter(
		(item) => item !== null,
	);
	// The watch rules of the current stages and of the whole pathways, each once
	const watch = followed.flatMap((item) =>
		(item.overview.evaluation?.watch ?? []).map((result) => ({
			id: result.criterion.id,
			pathway: item.pathway.name,
			rule: result.criterion.label ?? result.rule,
			holds: result.status === "met",
		})),
	);

	return (
		<>
			<View className="gap-2 rounded-card bg-surface p-4">
				<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
					Plan suivi
				</Text>
				<Text className="text-2xl font-semibold">{view.name}</Text>
				{headline ? (
					<View className="flex-row items-start gap-2">
						<Target size={16} color={colors.brand} style={{ marginTop: 3 }} />
						<Text className="flex-1 text-base">{headline.title}</Text>
					</View>
				) : view.synthetic ? (
					<Text className="text-muted">
						Un plan rassemble ce que tu suis en ce moment : tes programmes, tes
						parcours, tes indicateurs, et tes objectifs à court, moyen et long
						terme.
					</Text>
				) : null}
				{view.synthetic && (
					<Button
						className="self-start"
						onPress={() => router.push("/plan-edit/new")}
					>
						<Plus size={16} color={colors.accentForeground} />
						<Button.Label>Créer mon plan</Button.Label>
					</Button>
				)}
			</View>

			{props.main && <MainPathway item={props.main} />}

			{props.tracks.length > 0 && (
				<View className="gap-2">
					<SectionLabel
						label={
							props.tracks.length > 1 ? "Pistes parallèles" : "Piste parallèle"
						}
					/>
					{props.tracks.map((item) => (
						<TrackCard key={item.pathway.id} item={item} />
					))}
				</View>
			)}

			{!view.synthetic &&
				props.horizons.map((group) => (
					<View key={group.horizon} className="gap-2">
						<View className="flex-row items-baseline justify-between px-1">
							<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
								{group.label}
							</Text>
							<Text className="text-xs text-muted">{group.text}</Text>
						</View>
						<View className="rounded-card bg-surface px-4">
							{group.goals.length === 0 ? (
								<Pressable
									onPress={() =>
										router.push({
											pathname: "/goal-edit/[id]",
											params: { id: "new", horizon: group.horizon },
										})
									}
									accessibilityRole="button"
									className="flex-row items-center gap-3 py-3 active:opacity-70"
								>
									<Plus size={16} color={colors.mutedForeground} />
									<Text className="flex-1 text-muted">Ajouter un objectif</Text>
								</Pressable>
							) : (
								group.goals.map((result) => (
									<GoalRow
										key={result.goal.id}
										result={result}
										isPending={achieveGoal.isPending}
										onPress={() => router.push(`/goal-edit/${result.goal.id}`)}
										onAchieve={() =>
											achieveGoal.confirm(result.goal.id, result.goal.title)
										}
									/>
								))
							)}
						</View>
					</View>
				))}

			{watch.length > 0 && (
				<View className="gap-2">
					<SectionLabel label="Règles de vigilance" />
					<View className="gap-3 rounded-card bg-surface p-4">
						{watch.map((rule) => (
							<View key={rule.id} className="gap-0.5">
								<Text className="text-base">{rule.rule}</Text>
								<Text className="text-sm text-muted">
									{rule.pathway}
									{rule.holds ? (
										<Text className="text-sm font-medium text-warning-text">
											{" "}
											· en ce moment
										</Text>
									) : null}
								</Text>
							</View>
						))}
						<Text className="text-xs text-muted">{RULES_NOTICE}</Text>
					</View>
				</View>
			)}

			<View className="gap-2">
				<SectionLabel label="Gérer" />
				<View className="rounded-card bg-surface px-4">
					<LinkRow
						icon={Target}
						label="Plan et objectifs"
						isFirst
						onPress={() => router.push("/plans")}
					/>
					<LinkRow
						icon={ClipboardList}
						label="Programme"
						isFirst={false}
						onPress={() => router.push("/program")}
					/>
					<LinkRow
						icon={Route}
						label="Parcours"
						isFirst={false}
						onPress={() => router.push("/pathways")}
					/>
				</View>
			</View>
		</>
	);
}
