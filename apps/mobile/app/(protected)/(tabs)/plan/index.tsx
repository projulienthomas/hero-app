import { PlanOverview, PlanOverviewSkeleton } from "@/components/plan-overview";
import { Screen } from "@/components/screen";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import { overviewOf, stageLinks } from "@/lib/pathway/overview";
import { headlineGoal, outsideDays } from "@/lib/plan/plan-tab";
import { usePathwayData } from "@/lib/queries/pathways";
import { usePlanView } from "@/lib/queries/plans";

// « Programme »: the whole program on one screen, its stages from the first to the last, the current
// one open with its sessions. The stages show as soon as they are read; what is left before the next
// one follows once the journal and the sessions are.
export default function PlanTab() {
	const today = dayKeyOf(new Date());
	const plan = usePlanView();
	const data = usePathwayData(today);
	const programs = data.programs.data ?? [];

	const journal = {
		today,
		indicators: data.indicators.data ?? [],
		entries: data.entries.data ?? [],
		sessions: sessionFacts(data.sessions.data ?? []),
		// Archived programs' days too, for the names and the sessions a condition counts
		programDays: criteriaDays(programs),
		performances: data.performances,
	};
	const reading = data.isLoading ? "loading" : data.error ? "failed" : "ready";
	const withOverview = <T extends Parameters<typeof overviewOf>[0]>(
		pathway: T,
	) => {
		const overview = overviewOf(pathway, journal, data.snoozes);
		// Nothing is proposed from a journal not read yet
		return {
			pathway,
			overview:
				reading === "ready" ? overview : { ...overview, proposal: null },
		};
	};

	return (
		// The native tab bar leaves room for itself at the bottom
		<Screen
			edges={[]}
			contentContainerClassName="gap-6"
			state={{
				error:
					!!plan.error &&
					errorMessage(plan.error, "Impossible de charger le programme."),
				onRetry: () => plan.refetch(),
			}}
		>
			{plan.isLoading ? (
				<PlanOverviewSkeleton />
			) : (
				<PlanOverview
					main={
						plan.view.mainPathway ? withOverview(plan.view.mainPathway) : null
					}
					tracks={plan.view.tracks.map(withOverview)}
					days={activeDays(programs)}
					outside={outsideDays({
						days: activeDays(plan.view.programs),
						stageDays: stageLinks(data.pathways.data ?? [], today).stageDays,
						exerciseCounts: new Map(
							programs.flatMap((program) =>
								program.program_days.map(
									(day) => [day.id, day.slots?.[0]?.count ?? 0] as const,
								),
							),
						),
					})}
					goal={headlineGoal(plan.view.goals)?.title ?? null}
					today={today}
					reading={reading}
				/>
			)}
		</Screen>
	);
}
