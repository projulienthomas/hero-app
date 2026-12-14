import { useMutation, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import type { Indicator } from "@/lib/journal/indicators";
import type { Entry } from "@/lib/journal/values";
import type { ImportStep } from "@/lib/pathway/import-plan";

import { queryKeys } from "./client";
import { fetchJournalRows } from "./export-rows";
import {
	readImportContext,
	runImportSteps,
	runJournalImport,
	type ImportProgress,
} from "./import-run";

// What a pathway file is planned against. A mutation: read when a file is checked, never cached.
export function useImportContext() {
	return useMutation({ mutationFn: () => readImportContext(supabase) });
}

// Everything an import may have written is read again
function invalidateImported(queryClient: ReturnType<typeof useQueryClient>) {
	for (const key of [
		queryKeys.indicators,
		queryKeys.indicatorEntries,
		queryKeys.periodicDays,
		queryKeys.movements,
		queryKeys.movementSettings,
		queryKeys.programs,
		queryKeys.pathways,
		// A complete export also brings sessions, their exercises and the trophies they earn
		queryKeys.sessions,
		queryKeys.exercises,
		queryKeys.trophies,
		// Plans, their goals and the plan followed (ADR-0011)
		queryKeys.plans,
		queryKeys.goals,
		// Places and their equipment (ADR-0013)
		queryKeys.places,
		queryKeys.profile,
	]) {
		queryClient.invalidateQueries({ queryKey: key });
	}
}

// Writes the steps of a pathway file, in order
export function useRunImport() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: { steps: ImportStep[]; onProgress: ImportProgress }) =>
			runImportSteps(supabase, input.steps, input.onProgress),
		// Also after a failure: the steps before it were written
		onSettled: () => invalidateImported(queryClient),
	});
}

// The indicators and the whole journal, to plan a CSV against
export function useJournalForImport() {
	return useMutation({ mutationFn: () => fetchJournalRows(supabase) });
}

// Writes a journal CSV: the new indicators, then the values in batches
export function useRunJournalImport() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			created: Indicator[];
			writes: Entry[];
			onProgress: ImportProgress;
		}) => runJournalImport(supabase, input, input.onProgress),
		onSettled: () => invalidateImported(queryClient),
	});
}
