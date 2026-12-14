import { useLocalSearchParams, useRouter } from "expo-router";

import { PlanOverview } from "@/components/plan-overview";
import { PlanSessions } from "@/components/plan-sessions";
import { Screen } from "@/components/screen";
import { ViewPicker } from "@/components/view-picker";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { criteriaDays, sessionFacts } from "@/lib/pathway/model";
import { overviewOf } from "@/lib/pathway/overview";
import { usePathwayData } from "@/lib/queries/pathways";
import { usePlanGoals } from "@/lib/queries/plans";

const VIEWS = ["overview", "sessions"] as const;
type View = (typeof VIEWS)[number];
const LABELS: Record<View, string> = {
	overview: "Vue globale",
	sessions: "Séances",
};

// « Mon plan »: the active plan seen from above (its long-term goal, the stages of its main pathway,
// its tracks, its goals by term and its watch rules) or day by day (the program days to do now, with
// their exercises and doses). `?view=sessions` opens on the days. The plan, its programs and its
// pathways are edited from here.
export default function PlanTab() {
	const router = useRouter();
	const params = useLocalSearchParams<{ view?: string }>();
	const view: View = params.view === "sessions" ? "sessions" : "overview";
	const today = dayKeyOf(new Date());
	const plan = usePlanGoals(today);
	const data = usePathwayData(today);

	const journal = {
		today,
		indicators: data.indicators.data ?? [],
		entries: data.entries.data ?? [],
		sessions: sessionFacts(data.sessions.data ?? []),
		// Archived programs' days too, for the names and the sessions a criterion counts
		programDays: criteriaDays(data.programs.data ?? []),
		performances: data.performances,
	};
	const withOverview = <T extends Parameters<typeof overviewOf>[0]>(
		pathway: T,
	) => ({ pathway, overview: overviewOf(pathway, journal, data.snoozes) });
	const main = plan.view.mainPathway
		? withOverview(plan.view.mainPathway)
		: null;
	const tracks = plan.view.tracks.map(withOverview);

	return (
		// The native tab bar leaves room for itself at the bottom
		<Screen
			edges={[]}
			contentContainerClassName="gap-6"
			header={
				<ViewPicker
					views={VIEWS}
					labels={LABELS}
					value={view}
					onChange={(next) => router.setParams({ view: next })}
				/>
			}
			state={{
				isLoading: plan.isLoading,
				error:
					!!plan.error &&
					errorMessage(plan.error, "Impossible de charger le plan."),
				onRetry: () => plan.refetch(),
			}}
		>
			{view === "sessions" ? (
				<PlanSessions
					programs={plan.view.programs}
					pathways={data.pathways.data ?? []}
					today={today}
				/>
			) : (
				<PlanOverview
					view={plan.view}
					horizons={plan.horizons}
					main={main}
					tracks={tracks}
				/>
			)}
		</Screen>
	);
}
