import {
	useMutation,
	useQueryClient,
	type QueryClient,
} from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Alert } from "react-native";

import { supabase } from "@/config/supabase";
import { errorMessage } from "@/lib/errors";
import type { DayKey } from "@/lib/pathway/model";
import { startTransition } from "@/lib/pathway/start";

import { queryKeys, unwrap } from "./client";
import type { PathwayDetail } from "./types";

// Starting a pathway, moving its start and going back before it. The screens change on the tap, from
// the cache; the write follows, and a failure puts the pathway back as it was and says so. The alert
// is raised here rather than by the screen: the card that starts a pathway is gone by then.

async function changeInCache(
	queryClient: QueryClient,
	id: string,
	change: (pathway: PathwayDetail) => PathwayDetail,
) {
	await queryClient.cancelQueries({ queryKey: queryKeys.pathways });
	const previous = queryClient.getQueryData<PathwayDetail[]>(
		queryKeys.pathways,
	);
	queryClient.setQueryData<PathwayDetail[]>(queryKeys.pathways, (pathways) =>
		pathways?.map((pathway) => (pathway.id === id ? change(pathway) : pathway)),
	);
	return { previous };
}

function restore(
	queryClient: QueryClient,
	context: { previous?: PathwayDetail[] } | undefined,
	error: unknown,
	fallback: string,
) {
	if (context?.previous) {
		queryClient.setQueryData(queryKeys.pathways, context.previous);
	}
	Alert.alert("Erreur", errorMessage(error, fallback));
}

// « Commencer »: the only way a pathway starts, on its first stage, on the day the user picked
export function useStartPathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: { pathway: PathwayDetail; day: DayKey }) => {
			const row = startTransition(input.pathway, input.day);
			if (!row) throw new Error("A pathway without a stage cannot start");
			unwrap(await supabase.from("pathway_transitions").insert(row));
		},
		onMutate: (input) =>
			changeInCache(queryClient, input.pathway.id, (pathway) => {
				const row = startTransition(pathway, input.day);
				if (!row) return pathway;
				const now = new Date().toISOString();
				return {
					...pathway,
					transitions: [
						...pathway.transitions,
						{
							...row,
							id: randomUUID(),
							owner_id: pathway.owner_id,
							to_stage_name:
								pathway.stages.find((stage) => stage.id === row.to_stage_id)
									?.name ?? null,
							created_at: now,
							updated_at: now,
						},
					],
				};
			}),
		onError: (error, _input, context) =>
			restore(
				queryClient,
				context,
				error,
				"Impossible de commencer le programme.",
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// « Changer la date de départ »: the start keeps its row, only its day changes
export function useMoveStart() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			pathwayId: string;
			transitionId: string;
			day: DayKey;
		}) =>
			unwrap(
				await supabase
					.from("pathway_transitions")
					.update({ effective_on: input.day })
					.eq("id", input.transitionId),
			),
		onMutate: (input) =>
			changeInCache(queryClient, input.pathwayId, (pathway) => ({
				...pathway,
				transitions: pathway.transitions.map((transition) =>
					transition.id === input.transitionId
						? { ...transition, effective_on: input.day }
						: transition,
				),
			})),
		onError: (error, _input, context) =>
			restore(
				queryClient,
				context,
				error,
				"Impossible de changer la date de départ.",
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}

// « Remettre au départ »: every transition of the pathway goes, in one request, so it can never be left
// halfway. The journal, the sessions and the pathway itself are other rows, never touched.
export function useResetPathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (pathwayId: string) =>
			unwrap(
				await supabase
					.from("pathway_transitions")
					.delete()
					.eq("pathway_id", pathwayId),
			),
		onMutate: (pathwayId) =>
			changeInCache(queryClient, pathwayId, (pathway) => ({
				...pathway,
				transitions: [],
			})),
		onError: (error, _pathwayId, context) =>
			restore(
				queryClient,
				context,
				error,
				"Impossible de remettre le programme au départ.",
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.pathways }),
	});
}
