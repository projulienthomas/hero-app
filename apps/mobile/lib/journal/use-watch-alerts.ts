import { isTriggered } from "@/lib/pathway/criteria";
import { criteriaDays, sessionFacts } from "@/lib/pathway/model";
import { currentPathways, overviewOf } from "@/lib/pathway/overview";
import { reasonOf } from "@/lib/pathway/proposal";
import { usePathwayData } from "@/lib/queries/pathways";

export type WatchAlert = {
	/** The rule's id */
	id: string;
	/** The user's own words, as written or imported */
	text: string;
	stageId: string;
};

/**
 * The watch rules that hold today, read again at each answer: the journal shows one as soon as it
 * starts to hold. « Plus tard » on the home screen does not hide it here: the answer that triggers it
 * is new. null until everything a rule reads is there.
 */
export function useWatchAlerts(today: string): WatchAlert[] | null {
	const data = usePathwayData(today);
	if (data.isLoading || data.error) return null;
	const journal = {
		today,
		indicators: data.indicators.data ?? [],
		entries: data.entries.data ?? [],
		sessions: sessionFacts(data.sessions.data ?? []),
		programDays: criteriaDays(data.programs.data ?? []),
		performances: data.performances,
	};
	return currentPathways(data.pathways.data ?? []).flatMap((pathway) => {
		const { state, evaluation } = overviewOf(pathway, journal, {});
		if (!evaluation || !state.stageId) return [];
		const stageId = state.stageId;
		return evaluation.watch.filter(isTriggered).map((result) => ({
			id: result.criterion.id,
			text: reasonOf(result),
			stageId,
		}));
	});
}
