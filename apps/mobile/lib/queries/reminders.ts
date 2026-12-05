import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { notificationPermission } from "@/lib/notifications";
import type { ReminderSettings } from "@/lib/reminders/plan";
import {
	loadReminderSettings,
	saveReminderSettings,
} from "@/lib/reminders/storage";

import { queryKeys } from "./client";

// The reminder settings of this device (lib/reminders/storage.ts)
export function useReminderSettings() {
	return useQuery({
		queryKey: queryKeys.reminderSettings,
		queryFn: loadReminderSettings,
		staleTime: Infinity,
	});
}

export function useSaveReminderSettings() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: saveReminderSettings,
		// Shown at once: the reminders are planned again from the new settings
		onMutate: (settings: ReminderSettings) => {
			queryClient.setQueryData(queryKeys.reminderSettings, settings);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.reminderSettings }),
	});
}

// Where the system permission stands; read again when the app comes back (it may have changed in the
// system settings)
export function useNotificationPermission() {
	return useQuery({
		queryKey: queryKeys.notificationPermission,
		queryFn: notificationPermission,
		staleTime: 0,
	});
}
