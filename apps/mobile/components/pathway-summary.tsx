import { useRouter } from "expo-router";
import { AlertTriangle, ChevronRight, Flag } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { HomeSection } from "@/components/home-section";
import { DueReminderRow } from "@/components/pathway-reminders";
import { Text } from "@/components/ui/text";
import { dayKeyOf } from "@/lib/journal/dates";
import { noOrphan } from "@/lib/no-orphan";
import { stageLineText } from "@/lib/pathway/home";
import type { PathwayOverview } from "@/lib/pathway/overview";
import { dueReminders } from "@/lib/pathway/reminders";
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

/** What the app proposes for a pathway's current stage, in words; null when nothing is proposed */
export function proposalText(item: PathwayWithOverview): string | null {
	const proposal = item.overview.proposal;
	if (!proposal || !item.overview.state.stageId) return null;
	if (proposal.kind === "confirm_needed") {
		return `Reste à confirmer : ${proposal.pending.join(" · ")}`;
	}
	if (proposal.kind === "alert" || proposal.kind === "retreat") {
		return `Point de vigilance : « ${proposal.reasons[0]} »`;
	}
	const target = item.pathway.stages.find(
		(stage) => stage.id === proposal.toStageId,
	);
	return target
		? `Passage proposé vers « ${target.name} »`
		: "Fin du parcours proposée";
}

/** Where a pathway opens: its current stage, else the pathway */
const hrefOf = (item: PathwayWithOverview) =>
	item.overview.state.stageId
		? (`/stage/${item.overview.state.stageId}` as const)
		: (`/pathway/${item.pathway.id}` as const);

// A proposal inside the card, under the pathway it is for: tinted, it opens the stage
export function ProposalRow(props: {
	item: PathwayWithOverview;
	text: string;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const kind = props.item.overview.proposal?.kind;
	const watch = kind === "retreat" || kind === "alert";
	return (
		<Pressable
			onPress={() => router.push(hrefOf(props.item))}
			accessibilityRole="button"
			accessibilityLabel={`${props.item.pathway.name} : ${props.text}`}
			className={cn(
				"mb-3 flex-row items-center gap-3 rounded-xl p-3 active:opacity-70",
				watch ? "bg-warning-soft" : "bg-accent-soft",
			)}
		>
			{watch ? (
				<AlertTriangle size={18} color={colors.warning} />
			) : (
				<Flag size={18} color={colors.brand} />
			)}
			<Text className="flex-1 text-sm font-medium">{props.text}</Text>
			<ChevronRight size={16} color={colors.mutedForeground} />
		</Pressable>
	);
}

// « Mon parcours » on the home screen: the main pathway's current stage in one row (its day, the
// criteria met and a thin bar of them), then one compact line per parallel track. The app's proposal
// for a pathway stands under it, inside the card. Everything opens the stage, or the pathway when none
// is current. Hidden without a pathway. `remaining`: the criteria left to pass the stage, listed under
// it; `hideWatch`: the watch proposals stand elsewhere (the home screen's « Points de vigilance »).
export function PathwayCard(props: {
	main: PathwayWithOverview | null;
	tracks: PathwayWithOverview[];
	remaining?: string[];
	hideWatch?: boolean;
}) {
	const router = useRouter();
	const colors = useThemeColors();
	const main = props.main;
	if (!main) return null;

	const state = main.overview.state;
	const evaluation = main.overview.evaluation;
	const stage = main.pathway.stages.find((item) => item.id === state.stageId);
	const title =
		state.status === "active"
			? (state.stageName ?? "Étape supprimée")
			: main.pathway.name;
	const line =
		state.status === "active"
			? stageLineText(state, stage?.expected_days ?? null, evaluation)
			: positionText(main);
	const share =
		evaluation && evaluation.total > 0
			? evaluation.met / evaluation.total
			: null;
	const shownProposal = (item: PathwayWithOverview) => {
		const kind = item.overview.proposal?.kind;
		if (props.hideWatch && (kind === "alert" || kind === "retreat")) {
			return null;
		}
		return proposalText(item);
	};
	const mainProposal = shownProposal(main);
	const remaining = props.remaining ?? [];
	const today = dayKeyOf(new Date());
	// The reminders due of a pathway, under it until the user says they are done
	const dueOf = (item: PathwayWithOverview, withName: boolean) =>
		dueReminders(
			item.pathway.reminders,
			item.overview.state.startedOn,
			today,
		).map((reminder) => (
			<DueReminderRow
				key={reminder.reminder.id}
				state={reminder}
				today={today}
				pathwayName={withName ? item.pathway.name : undefined}
			/>
		));

	return (
		<HomeSection label="Mon parcours">
			<Pressable
				onPress={() => router.push(hrefOf(main))}
				accessibilityRole="button"
				accessibilityLabel={[
					state.status === "active" ? main.pathway.name : null,
					title,
					line,
				]
					.filter(Boolean)
					.join(", ")}
				accessibilityHint="Ouvre l’étape"
				className="flex-row items-center gap-3 py-3 active:opacity-70"
			>
				<View className="flex-1 gap-0.5">
					{state.status === "active" && (
						<Text className="text-xs text-muted" numberOfLines={1}>
							{main.pathway.name}
						</Text>
					)}
					<Text className="text-base font-medium" numberOfLines={2}>
						{title}
					</Text>
					{line ? <Text className="text-sm text-muted">{line}</Text> : null}
					{share !== null && (
						<View className="mt-1.5 h-2 overflow-hidden rounded-full bg-default">
							<View
								className="h-full rounded-full bg-accent"
								style={{ width: `${share * 100}%` }}
							/>
						</View>
					)}
				</View>
				<View className="flex-row items-center">
					<Text className="text-sm text-accent">Voir</Text>
					<ChevronRight size={15} color={colors.brand} />
				</View>
			</Pressable>
			{remaining.length > 0 && (
				<View
					className="mb-3 gap-1"
					accessible
					accessibilityLabel={`Reste pour passer : ${remaining.join(", ")}`}
				>
					<Text className="text-xs font-medium uppercase tracking-[0.5px] text-muted">
						Reste pour passer
					</Text>
					{remaining.slice(0, 3).map((rule) => (
						<Text key={rule} className="text-sm" numberOfLines={2}>
							· {noOrphan(rule)}
						</Text>
					))}
					{remaining.length > 3 && (
						<Text className="text-sm text-muted">
							et {remaining.length - 3} autre
							{remaining.length - 3 > 1 ? "s" : ""}
						</Text>
					)}
				</View>
			)}
			{mainProposal && <ProposalRow item={main} text={mainProposal} />}
			{dueOf(main, false)}

			{props.tracks.map((track) => {
				const trackState = track.overview.state;
				const where =
					trackState.status === "active"
						? (trackState.stageName ?? "Étape supprimée")
						: positionText(track);
				const proposal = shownProposal(track);
				return (
					<View key={track.pathway.id}>
						<Pressable
							onPress={() => router.push(hrefOf(track))}
							accessibilityRole="button"
							accessibilityLabel={`Piste ${track.pathway.name} : ${where}`}
							className="flex-row items-center gap-2 border-t border-border py-3 active:opacity-70"
						>
							<Text className="flex-1 text-sm" numberOfLines={2}>
								<Text className="text-sm font-medium">
									{track.pathway.name}
								</Text>
								<Text className="text-sm text-muted"> · {where}</Text>
							</Text>
							<ChevronRight size={15} color={colors.mutedForeground} />
						</Pressable>
						{proposal && <ProposalRow item={track} text={proposal} />}
						{dueOf(track, true)}
					</View>
				);
			})}
		</HomeSection>
	);
}
