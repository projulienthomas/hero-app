import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import type { IndicatorValues } from "@/lib/journal/indicators";
import { entryRow, type EntryValue } from "@/lib/journal/values";

import { fetchAllPages, queryClient, queryKeys, unwrap } from "./client";
import type { IndicatorEntry, IndicatorRow } from "./types";

const ENTRY_COLUMNS =
	"indicator_id, entry_date, value_number, value_text, value_choices";
const SAVE_ENTRY_KEY = [...queryKeys.indicatorEntries, "save"];

// Every indicator of the user in their order, archived ones included (their history stays visible)
export function useIndicators() {
	return useQuery({
		queryKey: queryKeys.indicators,
		queryFn: async (): Promise<IndicatorRow[]> =>
			unwrap(
				await supabase
					.from("indicators")
					.select("*")
					.order("position", { ascending: true })
					.order("created_at", { ascending: true }),
			),
	});
}

// The journal's values from a day (null: since the first one) to another, both included
export function useIndicatorEntries(from: string | null, to: string) {
	return useQuery({
		queryKey: queryKeys.indicatorEntriesRange(from, to),
		// Another week or month keeps the previous one on screen until it arrives
		placeholderData: keepPreviousData,
		// The whole journal at the first opening of a day, maybe without a network: as it was read an
		// earlier day, at once stale
		initialData: () =>
			from === null
				? queryClient
						.getQueriesData<IndicatorEntry[]>({
							queryKey: queryKeys.indicatorEntriesRange(null, to).slice(0, 2),
						})
						.filter(([key, rows]) => rows && String(key[2]) < to)
						.sort(([a], [b]) =>
							String(b[2]).localeCompare(String(a[2])),
						)[0]?.[1]
				: undefined,
		initialDataUpdatedAt: 0,
		queryFn: (): Promise<IndicatorEntry[]> =>
			fetchAllPages((first, last) => {
				const query = supabase
					.from("indicator_entries")
					.select(ENTRY_COLUMNS)
					.lte("entry_date", to)
					.order("entry_date", { ascending: true })
					.order("indicator_id", { ascending: true })
					.range(first, last);
				return from ? query.gte("entry_date", from) : query;
			}),
	});
}

// The days each periodic indicator was noted, its whole history: a few rows, read to know when the next
// one comes (lib/journal/periodic.ts)
export function usePeriodicDays(indicatorIds: string[]) {
	return useQuery({
		queryKey: [...queryKeys.periodicDays, ...indicatorIds],
		enabled: indicatorIds.length > 0,
		queryFn: (): Promise<
			Pick<IndicatorEntry, "indicator_id" | "entry_date">[]
		> =>
			fetchAllPages((first, last) =>
				supabase
					.from("indicator_entries")
					.select("indicator_id, entry_date")
					.in("indicator_id", indicatorIds)
					.order("entry_date", { ascending: true })
					.order("indicator_id", { ascending: true })
					.range(first, last),
			),
	});
}

type EntryInput = {
	indicatorId: string;
	/** The user's local calendar day, 'yyyy-MM-dd' (the Monday of the week for a weekly indicator) */
	date: string;
	/** null clears the value: the entry is deleted */
	value: EntryValue | null;
};

const isEntryOf = (entry: IndicatorEntry, input: EntryInput) =>
	entry.indicator_id === input.indicatorId && entry.entry_date === input.date;

// Puts a value (or its absence) in every cached range that holds its day
function writeCachedEntry(input: EntryInput) {
	const cached = queryClient.getQueriesData<IndicatorEntry[]>({
		queryKey: queryKeys.indicatorEntries,
	});
	for (const [key, entries] of cached) {
		const [, from, to] = key as readonly string[];
		if (!entries || !from || !to) continue;
		if ((from !== "all" && input.date < from) || input.date > to) continue;
		const others = entries.filter((entry) => !isEntryOf(entry, input));
		queryClient.setQueryData<IndicatorEntry[]>(
			key,
			input.value
				? [
						...others,
						{
							indicator_id: input.indicatorId,
							entry_date: input.date,
							...input.value,
						},
					]
				: others,
		);
	}
}

function readCachedEntry(input: EntryInput): EntryValue | null {
	const cached = queryClient.getQueriesData<IndicatorEntry[]>({
		queryKey: queryKeys.indicatorEntries,
	});
	for (const [, entries] of cached) {
		const entry = entries?.find((row) => isEntryOf(row, input));
		if (entry) {
			return {
				value_number: entry.value_number,
				value_text: entry.value_text,
				value_choices: entry.value_choices ?? null,
			};
		}
	}
	return null;
}

// Writes one value of the journal as soon as it is entered: an upsert on (indicator, day), or a delete
// when the value is cleared. The value shows at once and goes back to what it was if the write fails.
export function useSaveEntry() {
	return useMutation({
		mutationKey: SAVE_ENTRY_KEY,
		mutationFn: async (input: EntryInput) => {
			if (!input.value) {
				unwrap(
					await supabase
						.from("indicator_entries")
						.delete()
						.eq("indicator_id", input.indicatorId)
						.eq("entry_date", input.date),
				);
				return;
			}
			unwrap(
				await supabase.from("indicator_entries").upsert(
					entryRow({
						indicator_id: input.indicatorId,
						entry_date: input.date,
						...input.value,
					}),
					{ onConflict: "indicator_id,entry_date" },
				),
			);
		},
		onMutate: async (input) => {
			// A refetch already on its way would bring back the value from before this change
			await queryClient.cancelQueries({ queryKey: queryKeys.indicatorEntries });
			const previous = readCachedEntry(input);
			writeCachedEntry(input);
			return { previous };
		},
		// Only this value goes back: other values entered meanwhile stay
		onError: (_error, input, context) =>
			writeCachedEntry({ ...input, value: context?.previous ?? null }),
		// Values are entered in quick succession: refetch once the last write has answered, so an
		// earlier answer never overwrites a value still being saved
		onSettled: () => {
			if (queryClient.isMutating({ mutationKey: SAVE_ENTRY_KEY }) === 1) {
				queryClient.invalidateQueries({ queryKey: queryKeys.indicatorEntries });
				queryClient.invalidateQueries({ queryKey: queryKeys.periodicDays });
			}
		},
	});
}

export function useCreateIndicator() {
	const client = useQueryClient();

	return useMutation({
		mutationFn: async (
			input: IndicatorValues & { position: number },
		): Promise<IndicatorRow> =>
			unwrap(await supabase.from("indicators").insert(input).select().single()),
		onSuccess: () =>
			client.invalidateQueries({ queryKey: queryKeys.indicators }),
	});
}

// Edits an indicator, or archives it (archived_at set) and brings it back (archived_at null)
export function useUpdateIndicator() {
	const client = useQueryClient();

	return useMutation({
		mutationFn: async (input: {
			id: string;
			changes: Partial<IndicatorValues> & { archived_at?: string | null };
		}) =>
			unwrap(
				await supabase
					.from("indicators")
					.update(input.changes)
					.eq("id", input.id),
			),
		onSuccess: () =>
			client.invalidateQueries({ queryKey: queryKeys.indicators }),
	});
}

/** Saves the indicators' order: positions 1..n in the order given */
export function useReorderIndicators() {
	const client = useQueryClient();

	return useMutation({
		mutationFn: async (ids: string[]) => {
			const results = await Promise.all(
				ids.map((id, index) =>
					supabase
						.from("indicators")
						.update({ position: index + 1 })
						.eq("id", id),
				),
			);
			for (const result of results) unwrap(result);
		},
		// The new order shows at once
		onMutate: async (ids) => {
			await client.cancelQueries({ queryKey: queryKeys.indicators });
			const previous = client.getQueryData<IndicatorRow[]>(
				queryKeys.indicators,
			);
			client.setQueryData<IndicatorRow[]>(queryKeys.indicators, (rows) =>
				rows
					?.map((row) => {
						const index = ids.indexOf(row.id);
						return index < 0 ? row : { ...row, position: index + 1 };
					})
					.sort((a, b) => a.position - b.position),
			);
			return { previous };
		},
		onError: (_error, _ids, context) =>
			client.setQueryData(queryKeys.indicators, context?.previous),
		onSettled: () =>
			client.invalidateQueries({ queryKey: queryKeys.indicators }),
	});
}

// Deletes an indicator and, by cascade, every value entered for it
export function useDeleteIndicator() {
	const client = useQueryClient();

	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("indicators").delete().eq("id", id)),
		onSuccess: () => {
			client.invalidateQueries({ queryKey: queryKeys.indicators });
			client.invalidateQueries({ queryKey: queryKeys.indicatorEntries });
		},
	});
}
