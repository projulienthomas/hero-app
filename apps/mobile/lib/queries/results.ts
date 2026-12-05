// How the queries read Supabase's answers, without React: shared by the hooks (through client.ts) and
// by the modules that take a client as a parameter (export-rows.ts, import-run.ts).
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/** The app's typed client, or one made the same way (a script against a local database) */
export type Client = SupabaseClient<Database>;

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
