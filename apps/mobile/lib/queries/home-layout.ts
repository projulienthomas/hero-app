import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/context/supabase-provider";
import { DEFAULT_LAYOUT, type HomeLayout } from "@/lib/dashboard/registry";
import { loadHomeLayout, saveHomeLayout } from "@/lib/dashboard/storage";

import { queryKeys } from "./client";

// The home screen's layout of the signed-in account, kept on the device
export function useHomeLayout() {
	const { session } = useAuth();
	const userId = session?.user.id ?? null;
	return useQuery({
		queryKey: queryKeys.homeLayout(userId),
		queryFn: (): Promise<HomeLayout> =>
			userId ? loadHomeLayout(userId) : Promise.resolve(DEFAULT_LAYOUT),
		staleTime: Infinity,
	});
}

/** Saves the layout (null: back to the default one), shown at once */
export function useSaveHomeLayout() {
	const { session } = useAuth();
	const userId = session?.user.id ?? null;
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (layout: HomeLayout | null) => {
			if (userId) await saveHomeLayout(userId, layout);
		},
		onMutate: (layout) => {
			queryClient.setQueryData(
				queryKeys.homeLayout(userId),
				layout ?? DEFAULT_LAYOUT,
			);
		},
		onSettled: () =>
			queryClient.invalidateQueries({
				queryKey: queryKeys.homeLayout(userId),
			}),
	});
}
