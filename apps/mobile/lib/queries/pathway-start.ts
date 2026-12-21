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
import { startTransition, type ReferenceShift } from "@/lib/pathway/start";

import { queryKeys, unwrap } from "./client";
import type { IndicatorRow, PathwayDetail } from "./types";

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

const settle = (queryClient: QueryClient) => {
	queryClient.invalidateQueries({ queryKey: queryKeys.pathways });
	queryClient.invalidateQueries({ queryKey: queryKeys.indicators });
};

// Moves a reference period and the indicators asked during it from one period to another. Each write
// only touches rows still on the old period.
async function writeReference(
	pathwayId: string,
	indicatorIds: string[],
	old: { from: DayKey; to: DayKey },
	next: { from: DayKey; to: DayKey },
) {
	if (indicatorIds.length > 0) {
		unwrap(
			await supabase
				.from("indicators")
				.update({ ask_from: next.from, ask_until: next.to })
				.in("id", indicatorIds)
				.eq("ask_from", old.from)
				.eq("ask_until", old.to),
		);
	}
	unwrap(
		await supabase
			.from("pathways")
			.update({ baseline_from: next.from, baseline_to: next.to })
			.eq("id", pathwayId)
			.eq("baseline_from", old.from)
			.eq("baseline_to", old.to),
	);
}

// Writes a start, after the reference period when the user chose to set it to that start. The start
// comes last; when a write fails, the period goes back to where it was as far as the network allows.
async function withReference(
	pathwayId: string,
	shift: ReferenceShift | null,
	write: () => Promise<unknown>,
) {
	if (!shift) {
		await write();
		return;
	}
	const ids = shift.indicators.map((indicator) => indicator.id);
	const old = { from: shift.from, to: shift.to };
	const next = { from: shift.newFrom, to: shift.newTo };
	try {
		await writeReference(pathwayId, ids, old, next);
		await write();
	} catch (error) {
		await writeReference(pathwayId, ids, next, old).catch((undoError) =>
			console.warn("Reference period:", undoError),
		);
		throw error;
	}
}

const withShift = (pathway: PathwayDetail, shift: ReferenceShift | null) =>
	shift
		? { ...pathway, baseline_from: shift.newFrom, baseline_to: shift.newTo }
		: pathway;

// The indicators asked during the period, in the cache: the refetch puts them back after a failure
function shiftIndicators(
	queryClient: QueryClient,
	shift: ReferenceShift | null,
) {
	if (!shift) return;
	const ids = new Set(shift.indicators.map((indicator) => indicator.id));
	queryClient.setQueryData<IndicatorRow[]>(queryKeys.indicators, (rows) =>
		rows?.map((row) =>
			ids.has(row.id)
				? { ...row, ask_from: shift.newFrom, ask_until: shift.newTo }
				: row,
		),
	);
}

// « Commencer »: the only way a pathway starts, on its first stage, on the day the user picked
export function useStartPathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			pathway: PathwayDetail;
			day: DayKey;
			/** The reference period to set to this start, when the user chose to */
			shift: ReferenceShift | null;
		}) => {
			const row = startTransition(input.pathway, input.day);
			if (!row) throw new Error("A pathway without a stage cannot start");
			await withReference(input.pathway.id, input.shift, async () =>
				unwrap(await supabase.from("pathway_transitions").insert(row)),
			);
		},
		onMutate: (input) => {
			shiftIndicators(queryClient, input.shift);
			return changeInCache(queryClient, input.pathway.id, (pathway) => {
				const row = startTransition(pathway, input.day);
				if (!row) return pathway;
				const now = new Date().toISOString();
				return {
					...withShift(pathway, input.shift),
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
			});
		},
		onError: (error, _input, context) =>
			restore(
				queryClient,
				context,
				error,
				"Impossible de commencer le programme.",
			),
		onSettled: () => settle(queryClient),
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
			shift: ReferenceShift | null;
		}) =>
			withReference(input.pathwayId, input.shift, async () =>
				unwrap(
					await supabase
						.from("pathway_transitions")
						.update({ effective_on: input.day })
						.eq("id", input.transitionId),
				),
			),
		onMutate: (input) => {
			shiftIndicators(queryClient, input.shift);
			return changeInCache(queryClient, input.pathwayId, (pathway) => ({
				...withShift(pathway, input.shift),
				transitions: pathway.transitions.map((transition) =>
					transition.id === input.transitionId
						? { ...transition, effective_on: input.day }
						: transition,
				),
			}));
		},
		onError: (error, _input, context) =>
			restore(
				queryClient,
				context,
				error,
				"Impossible de changer la date de départ.",
			),
		onSettled: () => settle(queryClient),
	});
}

// « Remettre au départ »: every transition of the pathway goes in one request, so its history is never
// left halfway, and its reminders are to do again. The journal, the sessions and the pathway itself are
// other rows, never touched.
export function useResetPathway() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (pathway: PathwayDetail) => {
			// Counted from a start that no longer exists. First: if the second request fails, the pathway is
			// still started, as the alert says.
			if (pathway.reminders.some((reminder) => reminder.done_on !== null)) {
				unwrap(
					await supabase
						.from("pathway_reminders")
						.update({ done_on: null })
						.eq("pathway_id", pathway.id),
				);
			}
			unwrap(
				await supabase
					.from("pathway_transitions")
					.delete()
					.eq("pathway_id", pathway.id),
			);
		},
		onMutate: (input) =>
			changeInCache(queryClient, input.id, (pathway) => ({
				...pathway,
				transitions: [],
				reminders: pathway.reminders.map((reminder) => ({
					...reminder,
					done_on: null,
				})),
			})),
		onError: (error, _input, context) =>
			restore(
				queryClient,
				context,
				error,
				"Impossible de remettre le programme au départ.",
			),
		onSettled: () => settle(queryClient),
	});
}
