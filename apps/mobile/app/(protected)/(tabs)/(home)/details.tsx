import { useState } from "react";

import { CopyForClaude } from "@/components/copy-for-claude";
import { HomeLayoutSheet } from "@/components/home-layout-sheet";
import { HomeSkeleton } from "@/components/home-skeleton";
import {
	WIDGET_COMPONENTS,
	type HomeWidgetData,
} from "@/components/home-widgets";
import { Screen, ScreenMessage } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { RECENT_DAYS, resolveDashboard } from "@/lib/dashboard/registry";
import { useHomeData, useNow } from "@/lib/dashboard/use-home-data";
import { errorMessage } from "@/lib/errors";
import { pinnedIndicators } from "@/lib/journal/indicators";
import { milestones, recentMilestones } from "@/lib/motivation/milestones";
import { personalRecords, recentRecords } from "@/lib/motivation/records";
import {
	regularity,
	watchHolds,
	withProgramStart,
} from "@/lib/motivation/regularity";
import { dayStatuses } from "@/lib/pathway/streaks";
import { useHomeLayout } from "@/lib/queries/home-layout";
import { useGoals } from "@/lib/queries/plans";
import { useRecordRows } from "@/lib/queries/records";

// « Vue détaillée », one level under « Aujourd’hui »: what is left to pass the current stage and the other
// tracks, the pinned indicators, the regularity, the milestones and records, as widgets the user can
// arrange (lib/dashboard/registry.ts), then « Copier pour Claude ».
export default function HomeDetails() {
	const { now } = useNow();
	const home = useHomeData(now);
	// The milestones and the records: their widgets show once they have something recent
	const goals = useGoals();
	const recordRows = useRecordRows();
	const layout = useHomeLayout();
	const [customizing, setCustomizing] = useState(false);

	if (home.isLoading) {
		return (
			<Screen edges={[]}>
				<HomeSkeleton />
			</Screen>
		);
	}
	if (home.error) {
		return (
			<ScreenMessage
				message={errorMessage(home.error, "Impossible de charger ces données.")}
				action={{ label: "Réessayer", onPress: home.retry }}
				isAlert
			/>
		);
	}

	const statuses = dayStatuses(
		home.since,
		home.today,
		home.facts,
		home.allIndicators,
		home.entries,
	);
	const data: HomeWidgetData = {
		today: home.today,
		pathways: home.followed,
		pinned: pinnedIndicators(home.allIndicators),
		statuses,
		entries: home.entries,
		regularity: regularity({
			today: home.today,
			days: withProgramStart(home.days, home.programs),
			sessions: home.facts,
			indicators: home.allIndicators,
			entries: home.entries,
			statuses,
			watch: watchHolds(home.followed),
		}),
		milestones: recentMilestones(
			milestones(home.pathways, goals.data ?? []),
			home.today,
			RECENT_DAYS,
		),
		records: recentRecords(
			personalRecords(recordRows.data ?? []),
			home.today,
			RECENT_DAYS,
		),
	};

	return (
		<Screen edges={[]} contentContainerClassName="gap-6">
			{resolveDashboard(data, layout.data).map((id) => {
				const Widget = WIDGET_COMPONENTS[id];
				return <Widget key={id} data={data} />;
			})}
			<Button
				variant="ghost"
				size="sm"
				onPress={() => setCustomizing(true)}
				accessibilityHint="Choisis ce que cette vue montre, et dans quel ordre"
			>
				<Button.Label>Personnaliser</Button.Label>
			</Button>
			<CopyForClaude />
			<HomeLayoutSheet
				isOpen={customizing}
				onClose={() => setCustomizing(false)}
				ctx={data}
			/>
		</Screen>
	);
}
