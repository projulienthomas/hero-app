import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import { addDays } from "@/lib/journal/dates";
import type { PathwayDocument } from "@/lib/pathway/document";
import {
	performanceFacts,
	type DayKey,
	type PerformanceFact,
	type PerformanceRow,
} from "@/lib/pathway/model";
import { performanceMovementIds } from "@/lib/pathway/overview";
import type { ReminderValues } from "@/lib/pathway/reminders";
import {
	loadSnoozes,
	snoozeStage,
	type Snoozes,
} from "@/lib/pathway/snooze-storage";

import { fetchAllPages, queryKeys, unwrap } from "./client";
import { fetchPathways } from "./pathway-rows";
import { useIndicatorEntries, useIndicators } from "./journal";
import { usePrograms } from "./programs";
import { useSessionsRange } from "./sessions";
import type { Json } from "@/types/database";

import type { PathwayDetail, TransitionKind } from "./types";

// Every pathway of the user, the main one first, with stages, groups, criteria and transitions
// (ADR-0004). Archived ones are included: the screens leave them out.
export function usePathways() {
	return useQuery({
		queryKey: queryKeys.pathways,
		queryFn: () => fetchPathways(supabase),
	});
}

// Writes a pathway with its stages, their days, groups and criteria in one transaction. The document
// carries the ids the app generated: saving twice changes nothing. Refused when it would delete the
// current stage.
export function useSavePathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: { id: string; document: PathwayDocument }) =>
			unwrap(
				await supabase.rpc("save_pathway", {
					p_id: input.id,
					// A transport document: its shape is checked by the function
					p_pathway: input.document as unknown as Json,
				}),
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

export function useUpdatePathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			id: string;
			changes: { position?: number; archived_at?: string | null };
		}) =>
			unwrap(
				await supabase
					.from("pathways")
					.update(input.changes)
					.eq("id", input.id),
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// Makes a pathway the main one: it takes position 0, the others follow in their order
export function useSetMainPathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: { id: string; orderedIds: string[] }) => {
			const ids = [
				input.id,
				...input.orderedIds.filter((id) => id !== input.id),
			];
			for (const [position, id] of ids.entries()) {
				unwrap(
					await supabase.from("pathways").update({ position }).eq("id", id),
				);
			}
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

export function useDeletePathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("pathways").delete().eq("id", id)),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

export type TransitionInput = {
	pathway_id: string;
	from_stage_id: string | null;
	to_stage_id: string | null;
	kind: TransitionKind;
	/** The user's local calendar day */
	effective_on: DayKey;
	proposed: boolean;
	reason: string | null;
	note: string | null;
};

// A change of stage confirmed by the user, dated on their local day
export function useAddTransition() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: TransitionInput) =>
			unwrap(await supabase.from("pathway_transitions").insert(input)),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// Cancels the last transition: the stage before it is current again
export function useUndoTransition() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("pathway_transitions").delete().eq("id", id)),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// Confirms a manual criterion on a day the user picks, or cancels the confirmation (null). The app
// never confirms one on its own.
export function useConfirmCriterion() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: { id: string; confirmedOn: DayKey | null }) =>
			unwrap(
				await supabase
					.from("pathway_criteria")
					.update({ confirmed_on: input.confirmedOn })
					.eq("id", input.id),
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// A pathway's dated reminder (ADR-0004), added or edited by the user: plain writes on one table
export function useSaveReminder() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			/** null: a new reminder */
			id: string | null;
			pathwayId: string;
			values: ReminderValues;
		}) =>
			unwrap(
				input.id
					? await supabase
							.from("pathway_reminders")
							.update(input.values)
							.eq("id", input.id)
					: await supabase
							.from("pathway_reminders")
							.insert({ ...input.values, pathway_id: input.pathwayId }),
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// Marks a reminder done on the user's local day, or not done again (null)
export function useMarkReminderDone() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: { id: string; doneOn: DayKey | null }) =>
			unwrap(
				await supabase
					.from("pathway_reminders")
					.update({ done_on: input.doneOn })
					.eq("id", input.id),
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

export function useDeleteReminder() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("pathway_reminders").delete().eq("id", id)),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// "Plus tard" on an alert or a step back, per stage, kept on the device
export function useSnoozes() {
	return useQuery({
		queryKey: queryKeys.pathwaySnoozes,
		queryFn: (): Promise<Snoozes> => loadSnoozes(),
		staleTime: Infinity,
	});
}

export function useSnoozeStage() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: { stageId: string; until: DayKey | null }) =>
			snoozeStage(input.stageId, input.until),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathwaySnoozes }),
	});
}

// The movements performance criteria read, done in any session, and the variants done for a slot of one
// of them (ADR-0013): their working sets as facts. Under the exercises key, so saving an exercise
// refetches it. Empty when no pathway has such a criterion.
export function usePerformances(pathways: PathwayDetail[]) {
	const movementIds = performanceMovementIds(pathways);
	return useQuery({
		queryKey: [...queryKeys.exercises, "performances", ...movementIds],
		enabled: movementIds.length > 0,
		queryFn: async (): Promise<PerformanceFact[]> => {
			const slotIds = unwrap(
				await supabase.from("slots").select("id").in("movement_id", movementIds),
			).map((slot) => slot.id);
			const filter = [
				`movement_id.in.(${movementIds.join(",")})`,
				...(slotIds.length > 0 ? [`slot_id.in.(${slotIds.join(",")})`] : []),
			].join(",");
			return performanceFacts(
				await fetchAllPages<PerformanceRow>((first, last) =>
					supabase
						.from("logged_exercises")
						.select(
							"movement_id, session_id, created_at, feel, sessions(date_session), slot:slots(movement_id, tolerance), logged_sets(set_order, kind, side, reps, weight, duration_seconds)",
						)
						.or(filter)
						.order("created_at", { ascending: false })
						.order("id", { ascending: true })
						.range(first, last),
				),
			);
		},
	});
}

// How far back the screens read sessions (the home screen reads the same range: one cache)
export const PATHWAY_HISTORY_DAYS = 365;

// Everything a pathway screen evaluates criteria with: pathways, indicators and the whole journal,
// the last year of sessions, every program day with its cadence, and the snoozes. Shares its queries
// with the home screen.
export function usePathwayData(today: DayKey) {
	const pathways = usePathways();
	const indicators = useIndicators();
	const entries = useIndicatorEntries(null, today);
	const sessions = useSessionsRange(
		addDays(today, -(PATHWAY_HISTORY_DAYS - 1)),
		today,
	);
	const programs = usePrograms();
	const snoozes = useSnoozes();
	const performances = usePerformances(pathways.data ?? []);
	const queries = [
		pathways,
		indicators,
		entries,
		sessions,
		programs,
		// Read only when a current pathway has a performance criterion
		...(performanceMovementIds(pathways.data ?? []).length > 0
			? [performances]
			: []),
	];
	return {
		pathways,
		performances: performances.data ?? [],
		indicators,
		entries,
		sessions,
		programs,
		snoozes: snoozes.data ?? {},
		isLoading: queries.some((query) => query.isLoading),
		error: queries.find((query) => !query.data && query.error)?.error ?? null,
		refetch: () => queries.forEach((query) => query.refetch()),
	};
}
