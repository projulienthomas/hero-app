import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import type { VariantDose } from "@/lib/equipment/variant";

import { queryKeys, unwrap, unwrapMaybe } from "./client";
import type { PlaceRow } from "./types";

// Places and their equipment (ADR-0012), and the dose of a slot's variants. The app reads them to pick
// each slot's movement at the start of a session (lib/equipment/resolve.ts) and to round its targets.

// Every place of the user in their order
export function usePlaces() {
	return useQuery({
		queryKey: queryKeys.places,
		queryFn: async (): Promise<PlaceRow[]> =>
			unwrap(
				await supabase
					.from("places")
					.select("*")
					.order("position", { ascending: true })
					.order("created_at", { ascending: true }),
			),
	});
}

// The place of the last session done somewhere: « Où es-tu ? » offers it first
export function useLastPlaceId() {
	return useQuery({
		queryKey: [...queryKeys.sessions, "last-place"],
		queryFn: async (): Promise<string | null> =>
			(
				unwrapMaybe(
					await supabase
						.from("sessions")
						.select("place_id")
						.not("place_id", "is", null)
						.order("date_session", { ascending: false })
						.limit(1)
						.maybeSingle(),
				) as { place_id: string | null } | null
			)?.place_id ?? null,
	});
}

export type PlaceInput = Pick<
	PlaceRow,
	"name" | "equipment" | "band_levels" | "dumbbell_min_kg" | "dumbbell_step_kg"
>;

// Creates a place (id null), after the others, or changes one
export function useSavePlace() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			id: string | null;
			place: PlaceInput;
			position: number;
		}): Promise<PlaceRow> =>
			input.id
				? unwrap(
						await supabase
							.from("places")
							.update(input.place)
							.eq("id", input.id)
							.select()
							.single(),
					)
				: unwrap(
						await supabase
							.from("places")
							.insert({ ...input.place, position: input.position })
							.select()
							.single(),
					),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.places }),
	});
}

// Deletes a place; its sessions keep their exercises and lose their place
export function useDeletePlace() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) => {
			unwrap(await supabase.from("places").delete().eq("id", id).select());
		},
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.places });
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
		},
	});
}

// The label and dose of a slot's variant; null values: the slot's dose
export function useSaveVariantDose() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			slotId: string;
			movementId: string;
			dose: Required<VariantDose>;
		}) => {
			unwrap(
				await supabase
					.from("slot_alternatives")
					.update(input.dose)
					.eq("slot_id", input.slotId)
					.eq("movement_id", input.movementId)
					.select(),
			);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}
