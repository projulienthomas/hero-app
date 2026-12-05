import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { addDays, dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import { activeIndicators } from "@/lib/journal/indicators";
import { notificationsAvailable } from "@/lib/notifications";
import { activeDays, sessionFacts } from "@/lib/pathway/model";
import { stageLinks } from "@/lib/pathway/overview";
import { queryKeys } from "@/lib/queries/client";
import { useIndicatorEntries, useIndicators } from "@/lib/queries/journal";
import { PATHWAY_HISTORY_DAYS, usePathways } from "@/lib/queries/pathways";
import { usePrograms } from "@/lib/queries/programs";
import {
	useNotificationPermission,
	useReminderSettings,
} from "@/lib/queries/reminders";
import { useSessionsRange } from "@/lib/queries/sessions";
import { planReminders, type ReminderSettings } from "@/lib/reminders/plan";
import { applyReminders, reminderUrl } from "@/lib/reminders/schedule";

// Plans the reminders again whenever what they depend on changes: the queries below are the home
// screen's (same keys), so a session done, a journal value, a stage or a cadence changed refetch them
// and the plan follows. Also when the app comes back and at midnight.
function ReminderPlanner(props: { settings: ReminderSettings }) {
	const queryClient = useQueryClient();
	const [now, setNow] = useState(() => new Date());
	const today = dayKeyOf(now);
	const since = addDays(today, -(PATHWAY_HISTORY_DAYS - 1));

	const programs = usePrograms();
	const sessions = useSessionsRange(since, today);
	const indicators = useIndicators();
	const entries = useIndicatorEntries(null, today);
	const pathways = usePathways();
	const permission = useNotificationPermission();

	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			if (state !== "active") return;
			setNow(new Date());
			// The permission may have changed in the system settings
			queryClient.invalidateQueries({
				queryKey: queryKeys.notificationPermission,
			});
		});
		return () => subscription.remove();
	}, [queryClient]);

	useEffect(() => {
		const midnight = dateOfDayKey(addDays(today, 1)).getTime();
		const timer = setTimeout(
			() => setNow(new Date()),
			Math.max(1000, midnight - Date.now() + 1000),
		);
		return () => clearTimeout(timer);
	}, [today]);

	useEffect(() => {
		// Without every piece (offline), a plan could remind what is already done: the scheduled
		// reminders stay as they are
		if (
			!programs.data ||
			!sessions.data ||
			!indicators.data ||
			!entries.data ||
			!pathways.data ||
			!permission.data
		) {
			return;
		}
		const links = stageLinks(pathways.data, dayKeyOf(now));
		// An unchanged plan is left as it is
		applyReminders(
			planReminders(
				props.settings,
				{
					days: activeDays(programs.data, links.stageDays, links.states),
					sessions: sessionFacts(sessions.data),
					indicators: activeIndicators(indicators.data),
					entries: entries.data,
				},
				now,
			),
		);
	}, [
		props.settings,
		now,
		programs.data,
		sessions.data,
		indicators.data,
		entries.data,
		pathways.data,
		permission.data,
	]);

	return null;
}

/**
 * Keeps the scheduled reminders in line with the settings and the user's data, and opens the screen a
 * tapped reminder points to. Mounted once in the signed-in layout; renders nothing.
 */
export function ReminderSync() {
	const router = useRouter();
	const settings = useReminderSettings();
	const handled = useRef(new Set<string>());

	const enabled =
		settings.data !== undefined &&
		(settings.data.sessions.enabled || settings.data.journal.enabled);

	useEffect(() => {
		if (settings.data && !enabled) applyReminders([]);
	}, [settings.data, enabled]);

	useEffect(() => {
		if (!notificationsAvailable()) return;
		const open = (response: Notifications.NotificationResponse | null) => {
			if (
				!response ||
				response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
			) {
				return;
			}
			const url = reminderUrl(response);
			const key = `${response.notification.request.identifier}|${response.notification.date}`;
			if (!url || handled.current.has(key)) return;
			handled.current.add(key);
			router.navigate(url);
			Notifications.clearLastNotificationResponseAsync().catch(() => {});
		};
		// A tap that launched the app, then the taps while it runs
		Notifications.getLastNotificationResponseAsync()
			.then(open)
			.catch((error) => console.warn("Reminder tap:", error));
		const subscription =
			Notifications.addNotificationResponseReceivedListener(open);
		return () => subscription.remove();
	}, [router]);

	return enabled && settings.data ? (
		<ReminderPlanner settings={settings.data} />
	) : null;
}
