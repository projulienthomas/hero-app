import { useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { addDays, dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import { activeIndicators, routineIndicators } from "@/lib/journal/indicators";
import { journalDay } from "@/lib/journal/questions";
import { journalProgress } from "@/lib/journal/values";
import { dueToday } from "@/lib/pathway/cadence";
import {
	EVENING_START_HOUR,
	MORNING_END_HOUR,
	shownPathway,
	traceGap,
} from "@/lib/pathway/home";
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

	// A day without an exercise yet (the one a new account starts with) is nothing to do
	const filled = new Set(
		(programs.data ?? []).flatMap((program) =>
			program.program_days
				.filter((day) => day.slots?.some((slots) => slots.count > 0))
				.map((day) => day.id),
		),
	);
	const doableDays = days.filter((day) => filled.has(day.id));

	const allIndicators = indicatorsQuery.data ?? [];
	const indicators = activeIndicators(allIndicators);
	const entries = entriesQuery.data ?? [];
	// The same questions as the journal asks, so the card and « Question 1 sur 8 » agree. A periodic
	// indicator and an optional one are never counted as missing here.
	const asked = journalDay(
		indicators,
		today,
		{ sessions: facts, entries },
		null,
	);
	const expectsDaily = routineIndicators(indicators).some(
		(indicator) => indicator.cadence === "daily",
	);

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

	const followed = currentPathways(pathways).map((pathway) => ({
		pathway,
		overview: overviewOf(pathway, journalData, snoozes.data ?? {}),
	}));
	const items = dueToday(doableDays, facts, now);
	const daily = new Set(
		indicators
			.filter((indicator) => indicator.cadence === "daily")
			.map((indicator) => indicator.id),
	);

	return {
		today,
		since,
		programs: programs.data ?? [],
		sessions,
		facts,
		days,
		/** The days that have exercises, and those of them due today */
		doableDays,
		items,
		allIndicators,
		indicators,
		entries,
		/** The parts of the journal, with what is asked today and already noted */
		journal: (["morning", "day", "evening"] as const).map((moment) => ({
			moment,
			...journalProgress(
				asked.isDivided === (moment === "day") ? [] : asked[moment],
				entries,
				today,
			),
		})),
		/** Every pathway, archived or not */
		pathways,
		followed,
		/** Several days without anything done or noted, today left out */
		gap: traceGap({
			today,
			traceDays: [
				...facts
					.filter((session) => session.done)
					.map((session) => session.day),
				...entries
					.filter((entry) => daily.has(entry.indicator_id))
					.map((entry) => entry.entry_date),
			],
			startedOn: shownPathway(followed)?.overview.state.startedOn ?? null,
			expectsDaily:
				expectsDaily || items.some((item) => item.cadence === "per_day"),
		}),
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

/** Refreshes when something changes on its own: midnight, noon, the evening, or a waiting day available again (`times`) */
export function useWakeUp(now: Date, times: number[], refresh: () => void) {
	const midnight = dateOfDayKey(addDays(dayKeyOf(now), 1)).getTime();
	const hours = [MORNING_END_HOUR, EVENING_START_HOUR]
		.map((hour) => new Date(now).setHours(hour, 0, 0, 0))
		.filter((time) => time > now.getTime());
	const wakeAt = Math.min(midnight, ...hours, ...times);

	useEffect(() => {
		const timer = setTimeout(
			refresh,
			Math.max(1000, wakeAt - Date.now() + 500),
		);
		return () => clearTimeout(timer);
	}, [wakeAt]);
}
