import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/context/supabase-provider";

import {
	loadDayChoice,
	NO_CHOICE,
	saveDayChoice,
	type DayChoice,
} from "./day-choice";

/** What the user answered on « Aujourd’hui », and the way to change it: shown at once, saved behind */
export function useDayChoice() {
	const { session } = useAuth();
	const queryClient = useQueryClient();
	const userId = session?.user.id ?? null;
	const queryKey = ["home-day", userId];
	const query = useQuery({
		queryKey,
		queryFn: () =>
			userId ? loadDayChoice(userId) : Promise.resolve(NO_CHOICE),
		staleTime: Infinity,
	});
	return {
		/** undefined until it is read: the question about a gap waits for it */
		choice: query.data,
		update: (changes: Partial<DayChoice>) => {
			const next = { ...(query.data ?? NO_CHOICE), ...changes };
			queryClient.setQueryData(queryKey, next);
			if (userId) {
				saveDayChoice(userId, next).catch((error) =>
					console.warn("Day choice:", error),
				);
			}
		},
	};
}
