import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import { addDays, dateOfDayKey } from "@/lib/journal/dates";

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
	"*, program_day:program_days(id, name, program_id), logged_exercises(*, logged_sets(set_order, weight, reps, kind, side, duration_seconds), movement:movements(*))";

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

// The sessions from a local day to another, both included: their day, program day and whether they are
// done, for what is due today, the streaks and the day-by-day view. Bounds are the device's local
// midnights, so a session late in the evening stays on its day.
export function useSessionsRange(from: string, to: string) {
	return useQuery({
		queryKey: [...queryKeys.sessions, "range", from, to],
		// Another week or month keeps the previous one on screen until it arrives
		placeholderData: keepPreviousData,
		queryFn: (): Promise<SessionRangeItem[]> =>
			fetchAllPages((first, last) =>
				supabase
					.from("sessions")
					.select("id, program_day_id, date_session, ended_at, is_done, label")
					.gte("date_session", dateOfDayKey(from).toISOString())
					.lt("date_session", dateOfDayKey(addDays(to, 1)).toISOString())
					.order("date_session", { ascending: true })
					.order("id", { ascending: true })
					.range(first, last),
			),
	});
}

// A session as a cached list holds it (history, home screen, day-by-day view, last session): some of
// its columns, never its exercises
type ListedSession = Partial<Session> & Pick<Session, "id" | "date_session">;

function listedSessionsOf(data: unknown): ListedSession[] {
	if (Array.isArray(data)) return data;
	if (data && typeof data === "object") {
		if ("pages" in data && Array.isArray(data.pages)) return data.pages.flat();
		if ("id" in data) return [data as ListedSession];
	}
	return [];
}

// What the session screen shows at once while the session loads, from a list already in the cache.
// Only its header is meaningful (name, day, done): the screen waits for the real data for the rest.
function listedSession(id: string): SessionWithExercises | undefined {
	const cached = queryClient.getQueriesData<unknown>({
		queryKey: queryKeys.sessions,
	});
	for (const [, data] of cached) {
		const row = listedSessionsOf(data).find(
			(session) =>
				session?.id === id && typeof session.date_session === "string",
		);
		if (row) {
			return {
				id: row.id,
				date_session: row.date_session,
				label: row.label ?? null,
				is_done: row.is_done ?? false,
				program_day_id: row.program_day_id ?? null,
				comment: row.comment ?? null,
				body_weight: row.body_weight ?? 0,
				started_at: row.started_at ?? null,
				ended_at: row.ended_at ?? null,
				owner_id: row.owner_id ?? "",
				created_at: row.created_at ?? "",
				updated_at: row.updated_at ?? "",
				program_day: null,
				logged_exercises: [],
			};
		}
	}
	return undefined;
}

// `preview`: until the session arrives, show what a cached list knows of it (isPlaceholderData).
// Only for a screen that reads the header alone meanwhile: the guided session must wait for the real one.
export function useSession(id: string, options: { preview?: boolean } = {}) {
	return useQuery({
		queryKey: queryKeys.session(id),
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
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
			// Body weight changes re-evaluate trophies in the database
			queryClient.invalidateQueries({ queryKey: queryKeys.trophies });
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
