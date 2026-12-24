import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import { addDays, dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import { allDrafts } from "@/lib/session/draft-storage";
import {
	isEmptySession,
	withLocalSessions,
} from "@/lib/session/local-sessions";
import { sessionPreview } from "@/lib/session/preview";

import {
	fetchAllPages,
	queryClient,
	queryKeys,
	unwrap,
	unwrapMaybe,
} from "./client";
import type {
	Session,
	SessionListItem,
	SessionRangeItem,
	SessionWithExercises,
} from "./types";

const SESSIONS_PAGE_SIZE = 30;

const SESSION_DETAIL_SELECT =
	"*, program_day:program_days(id, name, program_id, execution_mode), logged_exercises(*, logged_sets(set_order, weight, reps, kind, side, duration_seconds, hold_seconds, distance_m, effort), movement:movements(*))";

export function useSessionsPages() {
	return useInfiniteQuery({
		queryKey: [...queryKeys.sessions, "pages"],
		initialPageParam: 0,
		queryFn: async ({ pageParam }): Promise<SessionListItem[]> => {
			const from = pageParam * SESSIONS_PAGE_SIZE;
			return unwrap(
				await supabase
					.from("sessions")
					.select(
						"id, date_session, label, is_done, comment, logged_exercises(count)",
					)
					.order("date_session", { ascending: false })
					.range(from, from + SESSIONS_PAGE_SIZE - 1),
			);
		},
		getNextPageParam: (lastPage, allPages) =>
			lastPage.length === SESSIONS_PAGE_SIZE ? allPages.length : undefined,
	});
}

export function useSessionsCount() {
	return useQuery({
		queryKey: [...queryKeys.sessions, "count"],
		queryFn: async () => {
			const { count, error } = await supabase
				.from("sessions")
				.select("id", { count: "exact", head: true });
			if (error) {
				throw error;
			}
			return count ?? 0;
		},
	});
}

export function useLastSession() {
	return useQuery({
		queryKey: [...queryKeys.sessions, "last"],
		queryFn: async (): Promise<Session | null> =>
			unwrapMaybe(
				await supabase
					.from("sessions")
					.select("*")
					.order("date_session", { ascending: false })
					.limit(1)
					.maybeSingle(),
			),
	});
}

// Recent sessions of the given program days: when each day was last done, for the rotation
export function useProgramDaySessions(dayIds: string[]) {
	return useQuery({
		queryKey: [...queryKeys.sessions, "by-day", dayIds.join()],
		enabled: dayIds.length > 0,
		queryFn: async () =>
			unwrap(
				await supabase
					.from("sessions")
					.select("program_day_id, date_session")
					.in("program_day_id", dayIds)
					.order("date_session", { ascending: false })
					.limit(100),
			),
	});
}

// Most recent session other than the current one (for "your last notes")
export function usePreviousSession(currentId: string) {
	return useQuery({
		queryKey: [...queryKeys.sessions, "previous", currentId],
		queryFn: async (): Promise<Session | null> =>
			unwrapMaybe(
				await supabase
					.from("sessions")
					.select("*")
					.neq("id", currentId)
					.order("date_session", { ascending: false })
					.limit(1)
					.maybeSingle(),
			),
	});
}

// The sessions already read up to an earlier day, with those of the phone since: enough to use the day
// before the server answers. Only for a period that ends later than one in the cache, long enough to be
// the same reading a day or more on.
function earlierRange(from: string, to: string) {
	const drafts = allDrafts();
	const read = queryClient
		.getQueriesData<SessionRangeItem[]>({
			queryKey: [...queryKeys.sessions, "range"],
		})
		.map(([key, rows]) => ({ from: String(key[2]), to: String(key[3]), rows }))
		.filter((range) => range.rows && range.from <= from && range.to < to)
		.filter((range) => range.to >= from)
		.sort((a, b) => b.to.localeCompare(a.to))[0];
	return (
		read?.rows &&
		withLocalSessions(
			read.rows.filter((row) => dayKeyOf(new Date(row.date_session)) >= from),
			drafts,
			from,
			to,
		)
	);
}

// The sessions from a local day to another, both included: their day, program day and whether they are
// done, for what is due today, the streaks and the day-by-day view. Bounds are the device's local
// midnights, so a session late in the evening stays on its day. What the phone holds and the server does
// not have yet is laid over it, and a session opened then left without an exercise is not in it
// (lib/session/local-sessions.ts).
export function useSessionsRange(from: string, to: string) {
	return useQuery({
		queryKey: [...queryKeys.sessions, "range", from, to],
		// Another week or month keeps the previous one on screen until it arrives
		placeholderData: keepPreviousData,
		// The first opening of the day, maybe without a network: what an earlier day read, at once stale
		initialData: () => earlierRange(from, to),
		initialDataUpdatedAt: 0,
		queryFn: async (): Promise<SessionRangeItem[]> => {
			const rows = await fetchAllPages((first, last) =>
				supabase
					.from("sessions")
					.select(
						"id, program_day_id, date_session, ended_at, is_done, label, logged_exercises(count)",
					)
					.gte("date_session", dateOfDayKey(from).toISOString())
					.lt("date_session", dateOfDayKey(addDays(to, 1)).toISOString())
					.order("date_session", { ascending: true })
					.order("id", { ascending: true })
					.range(first, last),
			);
			const drafts = allDrafts();
			return withLocalSessions(
				rows
					.filter((row) => !isEmptySession(row, drafts))
					.map(({ logged_exercises, ...row }) => ({
						...row,
						exercise_count: logged_exercises[0]?.count ?? 0,
					})),
				drafts,
				from,
				to,
			);
		},
	});
}

// What the session screen shows at once while the session loads, from a list already in the cache
function listedSession(id: string): SessionWithExercises | undefined {
	const cached = queryClient.getQueriesData<unknown>({
		queryKey: queryKeys.sessions,
	});
	return sessionPreview(
		id,
		cached.map(([, data]) => data),
	);
}

// `preview`: until the session arrives, show what a cached list knows of it (isPlaceholderData).
// Only for a screen that reads the header alone meanwhile: the guided session must wait for the real one.
// `isLocal`: the server does not have it yet, nothing is asked.
export function useSession(
	id: string,
	options: { preview?: boolean; isLocal?: boolean } = {},
) {
	return useQuery({
		queryKey: queryKeys.session(id),
		enabled: !options.isLocal,
		placeholderData: options.preview ? () => listedSession(id) : undefined,
		queryFn: async (): Promise<SessionWithExercises> =>
			unwrap(
				await supabase
					.from("sessions")
					.select(SESSION_DETAIL_SELECT)
					.eq("id", id)
					.order("created_at", { referencedTable: "logged_exercises" })
					.single(),
			),
	});
}

export function useCreateSession() {
	const queryClient = useQueryClient();

	return useMutation({
		// dayId null: a free session outside the program
		mutationFn: async (input: {
			ownerId: string;
			dayId: string | null;
			label: string;
			bodyWeight: number;
			/** Where it is done (ADR-0013); null: not said */
			placeId?: string | null;
		}): Promise<Session> =>
			unwrap(
				await supabase
					.from("sessions")
					.insert({
						owner_id: input.ownerId,
						date_session: new Date().toISOString(),
						program_day_id: input.dayId,
						label: input.label,
						body_weight: input.bodyWeight,
						place_id: input.placeId ?? null,
					})
					.select()
					.single(),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
	});
}

export function useUpdateSession() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: {
			id: string;
			changes: Partial<
				Pick<
					Session,
					| "body_weight"
					| "comment"
					| "date_session"
					| "is_done"
					| "started_at"
					| "ended_at"
				>
			>;
		}) =>
			unwrap(
				await supabase
					.from("sessions")
					.update(input.changes)
					.eq("id", input.id),
			),
		onSuccess: (_data, input) => {
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
			// Body weight changes re-evaluate trophies in the database
			queryClient.invalidateQueries({ queryKey: queryKeys.trophies });
			// A new date moves its performances in the windows of pathway criteria
			if (input.changes.date_session !== undefined) {
				queryClient.invalidateQueries({
					queryKey: [...queryKeys.exercises, "performances"],
				});
			}
		},
	});
}

export function useDeleteSession() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("sessions").delete().eq("id", id)),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
			queryClient.invalidateQueries({ queryKey: queryKeys.exercises });
			queryClient.invalidateQueries({ queryKey: queryKeys.trophies });
		},
	});
}
