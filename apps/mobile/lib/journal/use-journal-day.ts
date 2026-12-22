import * as Haptics from "expo-haptics";
import { useState } from "react";

import { errorMessage } from "@/lib/errors";
import { sessionFacts } from "@/lib/pathway/model";
import {
	useIndicatorEntries,
	useIndicators,
	usePeriodicDays,
	useSaveEntry,
} from "@/lib/queries/journal";
import { useSessionsRange } from "@/lib/queries/sessions";

import { weekOf } from "./dates";
import { activeIndicators, type Indicator } from "./indicators";
import { journalDay } from "./questions";
import { entryDateFor, indexEntries, normalizeValue } from "./values";

/** A tapped or typed value, the choices ticked of a multiple choice; null clears it */
export type RawValue = number | string | boolean | string[] | null;

/** One day of the journal: what it asks, the values noted, and how a value is saved */
export function useJournalDay(day: string) {
	const week = weekOf(day);
	const indicatorsQuery = useIndicators();
	const entriesQuery = useIndicatorEntries(week.from, week.to);
	const sessionsQuery = useSessionsRange(week.from, week.to);
	const saveEntry = useSaveEntry();
	// Values that could not be saved, by indicator and day
	const [errors, setErrors] = useState<Record<string, string>>({});
	// Pull to refresh, apart from the refetches that follow each saved value
	const [refreshing, setRefreshing] = useState(false);

	const indicators = activeIndicators(indicatorsQuery.data ?? []);
	const periodicIds = indicators
		.filter((indicator) => indicator.cadence === "periodic")
		.map((indicator) => indicator.id);
	const periodicQuery = usePeriodicDays(periodicIds);
	const entries = entriesQuery.data ?? [];
	const asked = journalDay(
		indicators,
		day,
		{ sessions: sessionFacts(sessionsQuery.data ?? []), entries },
		periodicQuery.data ?? null,
	);
	const index = indexEntries(entries);
	const keyOf = (indicator: Indicator) =>
		`${indicator.id}|${entryDateFor(indicator, day)}`;

	const refresh = async () => {
		setRefreshing(true);
		await Promise.all([
			indicatorsQuery.refetch(),
			entriesQuery.refetch(),
			sessionsQuery.refetch(),
			periodicIds.length > 0 ? periodicQuery.refetch() : null,
		]);
		setRefreshing(false);
	};

	const setErrorOf = (indicator: Indicator, message: string | null) =>
		setErrors((previous) => {
			const { [keyOf(indicator)]: _cleared, ...others } = previous;
			return message === null
				? others
				: { ...others, [keyOf(indicator)]: message };
		});

	// Shows the value at once and writes it behind. False when the value does not fit its indicator.
	const save = (indicator: Indicator, raw: RawValue): boolean => {
		const setError = (message: string | null) => setErrorOf(indicator, message);
		const result = normalizeValue(indicator, raw);
		if (!result.ok) {
			setError(result.message);
			return false;
		}
		setError(null);
		Haptics.selectionAsync();
		// A promise per value: several can be on their way, each reports its own failure
		saveEntry
			.mutateAsync({
				indicatorId: indicator.id,
				date: entryDateFor(indicator, day),
				value: result.value,
			})
			.catch((error) =>
				setError(errorMessage(error, "Impossible d’enregistrer cette valeur.")),
			);
		return true;
	};

	return {
		week,
		indicatorsQuery,
		entriesQuery,
		periodicQuery,
		/** Every indicator still entered, asked that day or not */
		indicators,
		entries,
		asked,
		// Another week shows the previous one until it arrives: its values are not this day's
		isLoading:
			indicatorsQuery.isLoading ||
			entriesQuery.isLoading ||
			entriesQuery.isPlaceholderData ||
			sessionsQuery.isLoading ||
			sessionsQuery.isPlaceholderData,
		valueOf: (indicator: Indicator) =>
			index.get(indicator.id, entryDateFor(indicator, day)),
		errorOf: (indicator: Indicator): string | undefined =>
			errors[keyOf(indicator)],
		clearErrorOf: (indicator: Indicator) => setErrorOf(indicator, null),
		save,
		refreshing,
		refresh,
	};
}
