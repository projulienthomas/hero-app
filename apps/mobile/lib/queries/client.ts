import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 1000 * 60,
			retry: 2,
		},
	},
});

// Cache keys, grouped by domain so a mutation can invalidate a whole family
export const queryKeys = {
	profile: ["profile"] as const,
	sessions: ["sessions"] as const,
	session: (id: string) => ["sessions", "detail", id] as const,
	movements: ["movements"] as const,
	movement: (id: string) => ["movements", "detail", id] as const,
	movementSettings: ["movement-settings"] as const,
	movementImageSources: ["movement-image-sources"] as const,
	exercises: ["exercises"] as const,
	exercise: (id: string) => ["exercises", "detail", id] as const,
	trophies: ["trophies"] as const,
	programs: ["programs"] as const,
	program: (id: string) => ["programs", id] as const,
	pathways: ["pathways"] as const,
	pathwaySnoozes: ["pathway-snoozes"] as const,
	indicators: ["indicators"] as const,
	indicatorEntries: ["indicator-entries"] as const,
	// Entries from a day (null: the whole history) to another, both included
	indicatorEntriesRange: (from: string | null, to: string) =>
		["indicator-entries", from ?? "all", to] as const,
};

// Supabase returns { data, error }: throw so React Query sees the failure.
// Without error, data is set (single rows, lists, mutations without select return null).
export function unwrap<T>(result: { data: T | null; error: unknown }): T {
	if (result.error) {
		throw result.error;
	}
	return result.data as T;
}

// For maybeSingle(): no row is a valid result
export function unwrapMaybe<T>(result: {
	data: T | null;
	error: unknown;
}): T | null {
	if (result.error) {
		throw result.error;
	}
	return result.data;
}

// PostgREST returns at most 1000 rows per request: reads a whole list page by page. `page` must sort
// its rows in a stable order. Stops at the first page that is not full; with `untilEmpty`, at the
// first empty page, which stays right if the server's row limit is ever lower than the page size.
export async function fetchAllPages<T>(
	page: (
		from: number,
		to: number,
	) => PromiseLike<{ data: T[] | null; error: unknown }>,
	options: { pageSize?: number; untilEmpty?: boolean } = {},
): Promise<T[]> {
	const pageSize = options.pageSize ?? 1000;
	const rows: T[] = [];
	for (;;) {
		const batch = unwrap(await page(rows.length, rows.length + pageSize - 1));
		rows.push(...batch);
		if (batch.length === 0) return rows;
		if (!options.untilEmpty && batch.length < pageSize) return rows;
	}
}
