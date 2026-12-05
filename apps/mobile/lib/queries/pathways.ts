import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import { addDays } from "@/lib/journal/dates";
import type { PathwayDocument } from "@/lib/pathway/document";
import type { DayKey } from "@/lib/pathway/model";
import {
	loadSnoozes,
	snoozeStage,
	type Snoozes,
} from "@/lib/pathway/snooze-storage";

import { queryKeys, unwrap } from "./client";
import { useIndicatorEntries, useIndicators } from "./journal";
import { usePrograms } from "./programs";
import { useSessionsRange } from "./sessions";
import type { Json } from "@/types/database";

import type { PathwayDetail, TransitionKind } from "./types";

const PATHWAY_SELECT =
	"*, pathway_stages(*, pathway_stage_days(program_day_id), pathway_criterion_groups(*)), pathway_criteria(*), pathway_transitions(*)";

const byPosition = (a: { position: number }, b: { position: number }) =>
	a.position - b.position;

// Every pathway of the user, the main one first, with stages, groups, criteria and transitions
// (ADR-0004). Archived ones are included: the screens leave them out.
export function usePathways() {
	return useQuery({
		queryKey: queryKeys.pathways,
		queryFn: async (): Promise<PathwayDetail[]> => {
			const rows = unwrap(
				await supabase
					.from("pathways")
					.select(PATHWAY_SELECT)
					.order("position", { ascending: true })
					.order("created_at", { ascending: true }),
			);
			return rows.map((row) => {
				const {
					pathway_stages: stageRows,
					pathway_criteria: criteria,
					pathway_transitions: transitions,
					...pathway
				} = row;
				const stages = [...stageRows].sort(byPosition);
				return {
					...pathway,
					stages: stages.map(
						({
							pathway_stage_days: days,
							pathway_criterion_groups: _groups,
							...stage
						}) => ({
							...stage,
							day_ids: days.map((day) => day.program_day_id),
						}),
					),
					groups: stages
						.flatMap((stage) => stage.pathway_criterion_groups)
						.sort(byPosition),
					criteria: [...criteria].sort(byPosition),
					transitions: [...transitions].sort(
						(a, b) =>
							a.effective_on.localeCompare(b.effective_on) ||
							a.created_at.localeCompare(b.created_at),
					),
				};
			});
		},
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
	const queries = [pathways, indicators, entries, sessions, programs];
	return {
		pathways,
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
