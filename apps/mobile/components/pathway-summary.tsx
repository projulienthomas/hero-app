import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { AlertTriangle, ChevronRight, Flag, Plus } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { PathwayTimeline, StageDots } from "@/components/pathway-timeline";
import { Text } from "@/components/ui/text";
import { stageSummaryText } from "@/lib/pathway/explain";
import type { PathwayOverview } from "@/lib/pathway/overview";
import type { PathwayDetail } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

export type PathwayWithOverview = {
	pathway: PathwayDetail;
	overview: PathwayOverview;
};

/** "Étape 3 sur 10", "Non commencé", "Terminé" */
export function positionText(item: PathwayWithOverview): string {
	const state = item.overview.state;
	if (state.status === "not_started") return "Non commencé";
	if (state.status === "finished") return "Terminé";
	const index = item.pathway.stages.findIndex(
		(stage) => stage.id === state.stageId,
	);
	return index >= 0
		? `Étape ${index + 1} sur ${item.pathway.stages.length}`
		: (state.stageName ?? "Étape supprimée");
}

// What the app proposes for a pathway's current stage, as a banner that opens the stage (no modal)
export function ProposalBanner(props: { item: PathwayWithOverview }) {
	const router = useRouter();
	const colors = useThemeColors();
	const proposal = props.item.overview.proposal;
	const stageId = props.item.overview.state.stageId;
	if (!proposal || !stageId) return null;
	const watch = proposal.kind === "retreat" || proposal.kind === "alert";
	const target =
		proposal.kind === "advance" || proposal.kind === "retreat"
			? props.item.pathway.stages.find(
					(stage) => stage.id === proposal.toStageId,
				)
			: null;
	const text =
		proposal.kind === "advance"
			? target
				? `Passage proposé vers « ${target.name} »`
				: "Fin du parcours proposée"
			: proposal.kind === "confirm_needed"
				? `Reste à confirmer : ${proposal.pending.join(" · ")}`
				: `Point de vigilance : « ${proposal.reasons[0]} »`;

	return (
		<Pressable
			onPress={() => router.push(`/stage/${stageId}`)}
			accessibilityRole="button"
			className={cn(
				"flex-row items-center gap-3 rounded-2xl p-4 active:opacity-70",
				watch ? "bg-warning-soft" : "bg-accent-soft",
			)}
		>
			{watch ? (
				<AlertTriangle size={20} color={colors.warning} />
			) : (
				<Flag size={20} color={colors.brand} />
			)}
			<View className="flex-1">
				<Text className="text-xs text-muted" numberOfLines={1}>
					{props.item.pathway.name}
				</Text>
				<Text className="text-base font-medium">{text}</Text>
			</View>
			<ChevronRight size={18} color={colors.mutedForeground} />
		</Pressable>
	);
}

// The pathways on the home screen: the main one with its timeline, its current stage and how many of
// its criteria are met, then one line per parallel pathway. Everything opens the pathway.
export function PathwaySummary(props: {
	main: PathwayWithOverview | null;
	tracks: PathwayWithOverview[];
}) {
	const router = useRouter();
	const colors = useThemeColors();

	if (!props.main) {
		return (
			<View className="gap-3 rounded-2xl bg-surface p-4">
				<View className="gap-0.5">
					<Text className="text-base font-semibold">
						Suis un parcours en étapes
					</Text>
					<Text className="text-sm text-muted">
						Des étapes, les critères que tu fixes pour passer à la suite, et ta
						progression jour après jour.
					</Text>
				</View>
				<View className="flex-row">
					<Button
						variant="secondary"
						onPress={() => router.push("/pathway-edit/new")}
					>
						<Plus size={16} color={colors.foreground} />
						<Button.Label>Créer un parcours</Button.Label>
					</Button>
				</View>
			</View>
		);
	}

	const main = props.main;
	const state = main.overview.state;
	const evaluation = main.overview.evaluation;
	const stage = main.pathway.stages.find((item) => item.id === state.stageId);
	const details = [
		positionText(main),
		state.status === "active" ? `jour ${state.daysInStage}` : null,
		stage?.expected_days ? `durée indicative ${stage.expected_days} j` : null,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<View className="gap-2">
			<Pressable
				onPress={() => router.push(`/pathway/${main.pathway.id}`)}
				accessibilityRole="button"
				className="gap-3 rounded-2xl bg-surface p-4 active:opacity-70"
			>
				<View className="flex-row items-center gap-2">
					<View className="flex-1">
						<Text className="text-xs font-semibold uppercase tracking-wide text-muted">
							Parcours
						</Text>
						<Text className="text-lg font-semibold" numberOfLines={1}>
							{main.pathway.name}
						</Text>
					</View>
					<ChevronRight size={18} color={colors.mutedForeground} />
				</View>
				{main.pathway.stages.length > 0 && (
					<PathwayTimeline segments={main.overview.segments} compact />
				)}
				<View className="gap-0.5">
					{state.status === "active" && (
						<Text className="text-base font-medium" numberOfLines={1}>
							{state.stageName ?? "Étape supprimée"}
						</Text>
					)}
					<Text className="text-sm text-muted">{details}</Text>
					{evaluation && evaluation.total > 0 && (
						<Text
							className={cn(
								"text-sm",
								evaluation.met === evaluation.total
									? "font-medium text-accent"
									: "text-muted",
							)}
						>
							{stageSummaryText(evaluation.met, evaluation.total)}
						</Text>
					)}
				</View>
			</Pressable>

			{props.tracks.map((track) => (
				<Pressable
					key={track.pathway.id}
					onPress={() => router.push(`/pathway/${track.pathway.id}`)}
					accessibilityRole="button"
					className="flex-row items-center gap-3 rounded-2xl bg-surface px-4 py-3 active:opacity-70"
				>
					<View className="flex-1 gap-1.5">
						<Text className="text-base font-medium" numberOfLines={1}>
							{track.pathway.name}
						</Text>
						<StageDots segments={track.overview.segments} />
					</View>
					<Text className="text-sm text-muted">{positionText(track)}</Text>
					<ChevronRight size={16} color={colors.mutedForeground} />
				</Pressable>
			))}
		</View>
	);
}
