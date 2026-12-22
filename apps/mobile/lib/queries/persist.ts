// Device copy of what a session and the home screen read, so that a routine can be noted and a session
// done with no network (ADR-0002).
// Only these queries are written; mutations never are (the session draft carries unsent sets).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import type { Query } from "@tanstack/react-query";
import type { PersistQueryClientOptions } from "@tanstack/react-query-persist-client";
import Constants from "expo-constants";

import { queryClient, queryKeys } from "./client";

const MAX_AGE_MS = 1000 * 60 * 60 * 24;

// Key prefixes: profile, session detail (with the id of its program), programs (the session's own, active
// or not, and the list), last performance per movement, movement settings
const OFFLINE_QUERY_KEYS = [
	queryKeys.profile,
	[...queryKeys.sessions, "detail"],
	queryKeys.programs,
	[...queryKeys.exercises, "last"],
	queryKeys.movementSettings,
	// The places: the guided session rounds its targets to the place's equipment (ADR-0013)
	queryKeys.places,
	[...queryKeys.sessions, "last-place"],
	// What is due today, and whether a watch rule holds
	[...queryKeys.sessions, "range"],
	queryKeys.indicators,
	[...queryKeys.indicatorEntries, "all"],
	queryKeys.pathways,
	[...queryKeys.exercises, "performances"],
];

// Past this size the copy could no longer be read back on every phone: it is kept without the journal,
// the only part that grows each day, rather than lost with the programs
const MAX_COPY_LENGTH = 1_500_000;

function isOfflineQuery(query: Query) {
	return OFFLINE_QUERY_KEYS.some((prefix) =>
		prefix.every((part, i) => query.queryKey[i] === part),
	);
}

// A restored query unused for gcTime would be dropped from the cache, then from the device copy
for (const prefix of OFFLINE_QUERY_KEYS) {
	queryClient.setQueryDefaults(prefix, { gcTime: MAX_AGE_MS });
}

const persister = createAsyncStoragePersister({
	storage: AsyncStorage,
	key: "query-cache",
	serialize: (client) => {
		// A failed refetch (no network) leaves what was read before: it is kept as it was read, or the
		// second launch without a network would find less than the first
		const queries = client.clientState.queries.map((query) => ({
			...query,
			state: {
				...query.state,
				status: "success" as const,
				fetchStatus: "idle" as const,
				error: null,
				fetchFailureCount: 0,
				fetchFailureReason: null,
			},
		}));
		const copy = (kept: typeof queries) =>
			JSON.stringify({
				...client,
				clientState: { ...client.clientState, queries: kept },
			});
		const text = copy(queries);
		return text.length <= MAX_COPY_LENGTH
			? text
			: copy(
					queries.filter(
						(query) => query.queryKey[0] !== queryKeys.indicatorEntries[0],
					),
				);
	},
});

export const persistOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
	persister,
	maxAge: MAX_AGE_MS,
	// A new app version may change the shape of the cached data
	buster: Constants.expoConfig?.version ?? "",
	dehydrateOptions: {
		shouldDehydrateQuery: (query) =>
			query.state.data !== undefined && isOfflineQuery(query),
		shouldDehydrateMutation: () => false,
	},
};

/** Drops the device copy: it is the user's data */
export async function clearPersistedQueries() {
	await persister.removeClient();
}
