import {
	useMutation,
	useQueries,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { supabase } from "@/config/supabase";

import { queryKeys, unwrap, unwrapMaybe } from "./client";
import { newestOf } from "@/lib/progression/history";
import type { StoredTargetReason } from "@/lib/progression/engine";
import type { Feel } from "@/lib/session/feel";
import type { Json } from "@/types/database";

import type { LoggedExerciseWithSession, SetKind, Trophy } from "./types";

const EXERCISE_SELECT =
	"*, logged_sets(set_order, weight, reps, kind, side, duration_seconds, hold_seconds, distance_m, effort, completed_at, target_weight, target_rep_min, target_rep_max, target_reason), movement:movements(*), sessions(id, date_session), slot:slots(tolerance)";

// A last performance has at least one working set done (reps or seconds): an exercise stopped after its
// warm-up, with only finisher parts, or with only empty rows saved by an older build, is not one (its
// targets would fall back to calibration). Filter with `.eq("working.kind", "working")` and
// PERFORMED_SET on the `working` embed.
const PERFORMANCE_SELECT = `${EXERCISE_SELECT}, working:logged_sets!inner(kind, reps, duration_seconds)`;
const PERFORMED_SET = "reps.gt.0,duration_seconds.gt.0";

export function useLoggedExercise(id: string) {
	return useQuery({
		queryKey: queryKeys.exercise(id),
		queryFn: async (): Promise<LoggedExerciseWithSession> =>
			unwrap(
				await supabase
					.from("logged_exercises")
					.select(EXERCISE_SELECT)
					.eq("id", id)
					.single(),
			),
	});
}

// Every logged exercise of a movement, oldest first (progress chart)
export function useMovementHistory(movementId: string | null) {
	return useQuery({
		queryKey: [...queryKeys.exercises, "history", movementId],
		enabled: Boolean(movementId),
		queryFn: async (): Promise<LoggedExerciseWithSession[]> =>
			unwrap(
				await supabase
					.from("logged_exercises")
					.select(EXERCISE_SELECT)
					.eq("movement_id", movementId as string)
					.order("created_at", { ascending: true }),
			),
	});
}

// Movement of the most recent logged exercise (default of the stats screen)
export function useLastLoggedMovementId() {
	return useQuery({
		queryKey: [...queryKeys.exercises, "last-movement"],
		queryFn: async (): Promise<string | null> => {
			const row: { movement_id: string } | null = unwrapMaybe(
				await supabase
					.from("logged_exercises")
					.select("movement_id")
					.order("created_at", { ascending: false })
					.limit(1)
					.maybeSingle(),
			);
			return row?.movement_id ?? null;
		},
	});
}

// How many performances the targets read: the last one, and the ones before it for a stagnation
export const PERFORMANCES_READ = 3;

// A movement's performances, newest first by the date of their session (a session logged late for an
// earlier day does not become the base of the targets), then by when they were recorded. Also sorted
// on the device by the same rule (lib/progression/history.ts).
function performancesQuery(movementId: string) {
	return supabase
		.from("logged_exercises")
		.select(PERFORMANCE_SELECT)
		.eq("movement_id", movementId)
		.eq("working.kind", "working")
		.or(PERFORMED_SET, { referencedTable: "working" });
}

// The newest performances of a movement. An exercise logged without a session (the Mongo era's) has no
// session date to order by: the newest of each kind are read apart, then merged by the device's rule, so
// neither kind hides the other.
async function readPerformances(
	movementId: string,
	count: number,
): Promise<LoggedExerciseWithSession[]> {
	const [dated, undated]: LoggedExerciseWithSession[][] = await Promise.all([
		performancesQuery(movementId)
			.not("session_id", "is", null)
			.order("sessions(date_session)", { ascending: false })
			.order("created_at", { ascending: false })
			.limit(count)
			.then(unwrap),
		performancesQuery(movementId)
			.is("session_id", null)
			.order("created_at", { ascending: false })
			.limit(count)
			.then(unwrap),
	]);
	return newestOf(dated, undated, count);
}

// The last performances on a movement, newest first: the first is the base of the next targets
export function useRecentPerformances(movementId: string | null) {
	return useQuery({
		queryKey: [...queryKeys.exercises, "last", movementId, PERFORMANCES_READ],
		enabled: Boolean(movementId),
		queryFn: () => readPerformances(movementId as string, PERFORMANCES_READ),
	});
}

/** A session does a movement in two of its slots at most, as a rule: read past its own exercises */
const OWN_EXERCISES_READ = 2;

// The last performances of several movements before a session (guided session), newest first: the
// session's own exercises are left out, so its targets do not change while it is being done. The rows are
// shared by every session (left out here, not in the request): a session just opened shows its targets
// at once, and without a network.
export function useLastPerformances(
	movementIds: string[],
	beforeSessionId: string,
) {
	const count = PERFORMANCES_READ + OWN_EXERCISES_READ;
	return useQueries({
		queries: movementIds.map((movementId) => ({
			queryKey: [...queryKeys.exercises, "last", movementId, count],
			queryFn: () => readPerformances(movementId, count),
		})),
		combine: (results) => ({
			// undefined: not loaded yet (or not cached offline); empty: never performed
			byMovement: new Map(
				movementIds.map((id, i) => [
					id,
					results[i]?.data
						?.filter((row) => row.session_id !== beforeSessionId)
						.slice(0, PERFORMANCES_READ),
				]),
			),
			isLoading: results.some((result) => result.isLoading),
		}),
	});
}

export type SaveExerciseInput = {
	id?: string;
	movementId: string;
	slotId?: string | null;
	sessionId?: string;
	comment: string;
	/** 0-10; left out, a rewrite keeps the stored effort */
	effort?: number | null;
	/** Left out, a rewrite keeps the stored feel (lib/session/feel.ts) */
	feel?: Feel | null;
	sets: {
		weight: number;
		reps: number;
		kind?: SetKind;
		side?: "left" | "right" | null;
		completed_at?: string;
		target_weight?: number | null;
		target_rep_min?: number | null;
		target_rep_max?: number | null;
		target_reason?: StoredTargetReason | null;
		duration_seconds?: number | null;
		hold_seconds?: number | null;
		distance_m?: number | null;
		effort?: number | null;
	}[];
};

// save_exercise writes the logged exercise and its sets in one transaction; trophies are
// re-evaluated by the database and the ones this save unlocked are returned
export async function saveExercise(
	input: SaveExerciseInput,
): Promise<{ id: string; new_trophies: Trophy[] }> {
	const result = unwrap(
		await supabase.rpc("save_exercise", {
			p_movement_id: input.movementId,
			p_sets: input.sets,
			p_session_id: input.sessionId,
			p_comment: input.comment,
			p_id: input.id,
			p_slot_id: input.slotId ?? undefined,
			p_effort: input.effort ?? undefined,
			p_feel: (input.feel ?? undefined) as Json | undefined,
		}),
	);
	return result as unknown as { id: string; new_trophies: Trophy[] };
}

export function useSaveExercise() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: saveExercise,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.exercises });
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
			queryClient.invalidateQueries({ queryKey: queryKeys.trophies });
		},
	});
}

export function useDeleteExercise() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("logged_exercises").delete().eq("id", id)),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.exercises });
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
			queryClient.invalidateQueries({ queryKey: queryKeys.trophies });
		},
	});
}
