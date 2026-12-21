import { useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { addDays, dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import {
	activeIndicators,
	askedIndicators,
	routineIndicators,
} from "@/lib/journal/indicators";
import { journalProgress } from "@/lib/journal/values";
import { dueToday } from "@/lib/pathway/cadence";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import {
	currentPathways,
	overviewOf,
	stageLinks,
} from "@/lib/pathway/overview";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import {
	PATHWAY_HISTORY_DAYS,
	usePathways,
	usePerformances,
	useSnoozes,
} from "@/lib/queries/pathways";
import { usePrograms } from "@/lib/queries/programs";
import { useSessionsRange } from "@/lib/queries/sessions";

/** The queries of « Aujourd’hui » and « Vue détaillée », and what both compute from them */
export function useHomeData(now: Date) {
	const today = dayKeyOf(now);
	// Streaks look back a year at most (the pathway screens read the same range)
	const since = addDays(today, -(PATHWAY_HISTORY_DAYS - 1));

	const programs = usePrograms();
	const sessionsRange = useSessionsRange(since, today);
	const indicatorsQuery = useIndicators();
	// Every entry up to today: the Progression screen reads the same query to compare with the start
	const entriesQuery = useIndicatorEntries(null, today);
	const pathwaysQuery = usePathways();
	const performances = usePerformances(pathwaysQuery.data ?? []);
	const snoozes = useSnoozes();
	// Without the pathways, days linked to a stage would show as due
	const queries = [
		programs,
		sessionsRange,
		indicatorsQuery,
		entriesQuery,
		pathwaysQuery,
	];

	const sessions = sessionsRange.data ?? [];
	const facts = sessionFacts(sessions);
	const pathways = pathwaysQuery.data ?? [];
	// A program day linked to stages is only due while one of them is current
	const links = stageLinks(pathways, today);
	const days = activeDays(programs.data ?? [], links.stageDays, links.states);

	const allIndicators = indicatorsQuery.data ?? [];
	const indicators = activeIndicators(allIndicators);
	const entries = entriesQuery.data ?? [];
	// A periodic indicator is noted when its day comes: never counted as missing here
	const routine = routineIndicators(indicators);

	// The pathways: the main one first, the others as parallel tracks
	const journalData = {
		today,
		indicators: allIndicators,
		entries,
		sessions: facts,
		// Archived programs' days too, for the names and the sessions a criterion counts
		programDays: criteriaDays(programs.data ?? []),
		performances: performances.data ?? [],
	};

	return {
		today,
		since,
		programs: programs.data ?? [],
		sessions,
		facts,
		days,
		items: dueToday(days, facts, now),
		allIndicators,
		indicators,
		entries,
		journal:
			routine.length > 0
				? journalProgress(
						askedIndicators(routine, today, { sessions: facts, entries }),
						entries,
						today,
					)
				: null,
		/** Every pathway, archived or not */
		pathways,
		followed: currentPathways(pathways).map((pathway) => ({
			pathway,
			overview: overviewOf(pathway, journalData, snoozes.data ?? {}),
		})),
		isLoading: queries.some((query) => query.isLoading),
		error: queries.find((query) => !query.data && query.error)?.error ?? null,
		retry: () => queries.forEach((query) => query.refetch()),
	};
}

/** The moment a screen computes from: refreshed on focus and when the app comes back */
export function useNow() {
	const navigation = useNavigation();
	const [now, setNow] = useState(() => new Date());

	// The tab's stack passes the tab's focus on to this screen: coming back to the tab, or back from a
	// screen pushed over the tabs, both refresh it. (useFocusEffect listens to the same event, but needs
	// a memoised callback.)
	useEffect(
		() => navigation.addListener("focus", () => setNow(new Date())),
		[navigation],
	);

	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			if (state === "active") setNow(new Date());
		});
		return () => subscription.remove();
	}, []);

	return { now, refresh: () => setNow(new Date()) };
}

/** Refreshes when something changes on its own: midnight, or a waiting day available again (`times`) */
export function useWakeUp(now: Date, times: number[], refresh: () => void) {
	const midnight = dateOfDayKey(addDays(dayKeyOf(now), 1)).getTime();
	const wakeAt = Math.min(midnight, ...times);

	useEffect(() => {
		const timer = setTimeout(
			refresh,
			Math.max(1000, wakeAt - Date.now() + 500),
		);
		return () => clearTimeout(timer);
	}, [wakeAt]);
}
