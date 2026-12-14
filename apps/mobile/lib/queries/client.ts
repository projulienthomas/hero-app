import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 1000 * 60,
			retry: 2,
		},
	},
});

// Cache keys, grouped by domain so a mutation can invalidate a whole family
export const queryKeys = {
	profile: ["profile"] as const,
	sessions: ["sessions"] as const,
	session: (id: string) => ["sessions", "detail", id] as const,
	movements: ["movements"] as const,
	movement: (id: string) => ["movements", "detail", id] as const,
	movementSettings: ["movement-settings"] as const,
	movementImageSources: ["movement-image-sources"] as const,
	exercises: ["exercises"] as const,
	exercise: (id: string) => ["exercises", "detail", id] as const,
	trophies: ["trophies"] as const,
	programs: ["programs"] as const,
	program: (id: string) => ["programs", id] as const,
	pathways: ["pathways"] as const,
	pathwaySnoozes: ["pathway-snoozes"] as const,
	// Plans and their goals (ADR-0011)
	plans: ["plans"] as const,
	goals: ["goals"] as const,
	// Where the user trains and the equipment there (ADR-0013)
	places: ["places"] as const,
	// Kept on the device: the reminder settings and the system permission
	reminderSettings: ["reminder-settings"] as const,
	homeLayout: (userId: string | null) => ["home-layout", userId] as const,
	notificationPermission: ["notification-permission"] as const,
	indicators: ["indicators"] as const,
	indicatorEntries: ["indicator-entries"] as const,
	// The days periodic indicators were noted (apart from indicatorEntries, whose keys are ranges)
	periodicDays: ["indicator-periodic-days"] as const,
	// Entries from a day (null: the whole history) to another, both included
	indicatorEntriesRange: (from: string | null, to: string) =>
		["indicator-entries", from ?? "all", to] as const,
};

export { fetchAllPages, unwrap, unwrapMaybe } from "./results";
