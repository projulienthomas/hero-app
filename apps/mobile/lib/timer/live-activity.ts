// The Live Activity of each countdown on iOS (ADR-0008): Dynamic Island and lock screen, through
// expo-widgets. One activity per countdown ("timer", "rest"), started, updated and ended locally (no
// push) by the same calls that save the countdown or schedule its end notification, so the three never
// disagree. What is shown comes from `planActivity` (live-activity-content.ts). A no-op on Android, in
// a build without the native module, and when Live Activities are off: an error here never reaches the
// countdown.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";
import type {
	LiveActivity,
	LiveActivityDismissalPolicy,
	LiveActivityFactory,
} from "expo-widgets";
import { AppState, Platform } from "react-native";

import { countdownActivityLayout } from "./live-activity-layout";
import {
	ACTIVITY_KINDS,
	parseActivityInputs,
	planActivity,
	type ActivityInput,
	type ActivityKind,
	type ActivityProps,
} from "./live-activity-content";

// The inputs of the activities shown, so a relaunch can redraw or end them; cleared with them
const KEY = "live-activity:v1";

// The name of each activity type: the system keeps it in the activity, `getInstances` filters on it
const NAMES: Record<ActivityKind, string> = {
	timer: "CountdownTimer",
	rest: "CountdownRest",
};

const factories: Partial<
	Record<ActivityKind, LiveActivityFactory<ActivityProps>>
> = {};
// What each activity shows, by activity id, so an unchanged countdown writes nothing
const shown = new Map<string, string>();
const inputs: Partial<Record<ActivityKind, ActivityInput>> = {};
const reviews: Partial<Record<ActivityKind, ReturnType<typeof setTimeout>>> =
	{};
// Changes run one after the other, per kind, so only the latest countdown is shown
const queues: Record<ActivityKind, Promise<void>> = {
	timer: Promise.resolve(),
	rest: Promise.resolve(),
};
let started = false;
// Kinds changed since launch: newer than what was kept on the device
const touched = new Set<ActivityKind>();
let hydrated: Promise<void> | null = null;

/** False on Android and in a build without the module (Expo Go, an older build) */
export function liveActivitiesAvailable(): boolean {
	return (
		Platform.OS === "ios" && requireOptionalNativeModule("ExpoWidgets") !== null
	);
}

function factoryOf(kind: ActivityKind): LiveActivityFactory<ActivityProps> {
	const existing = factories[kind];
	if (existing) return existing;
	// Required here, not imported: importing it loads its native module, which may not be in the build
	const { createLiveActivity } =
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		require("expo-widgets") as typeof import("expo-widgets");
	const created = createLiveActivity<ActivityProps>(
		NAMES[kind],
		countdownActivityLayout,
	);
	factories[kind] = created;
	return created;
}

/** Reads back, once, the inputs a previous run kept */
function hydrate(): Promise<void> {
	hydrated ??= AsyncStorage.getItem(KEY)
		.then((raw) => {
			const kept = raw ? parseActivityInputs(JSON.parse(raw)) : {};
			for (const kind of ACTIVITY_KINDS) {
				if (!touched.has(kind) && kept[kind]) inputs[kind] = kept[kind];
			}
		})
		.catch((error) => console.warn("Live Activity:", error));
	return hydrated;
}

async function persistInputs() {
	await AsyncStorage.setItem(KEY, JSON.stringify(inputs));
}

async function apply(kind: ActivityKind) {
	clearTimeout(reviews[kind]);
	const input = inputs[kind] ?? null;
	const now = Date.now();
	const plan = planActivity(kind, input, now);
	const factory = factoryOf(kind);
	const instances: LiveActivity<ActivityProps>[] = factory.getInstances();

	if (plan.action === "end") {
		await Promise.all(instances.map((instance) => endNow(instance)));
		return;
	}

	if (plan.action === "finish") {
		// Ended on its last state; the system removes it from the Island at once, from the lock screen
		// at `dismissAt`
		const policy: LiveActivityDismissalPolicy =
			plan.dismissAt === null
				? "immediate"
				: { after: new Date(plan.dismissAt) };
		await Promise.all(
			instances.map(async (instance) => {
				shown.delete(instance.getId());
				await instance.end(policy, plan.props, new Date(now));
			}),
		);
		delete inputs[kind];
		await persistInputs();
		return;
	}

	const signature = JSON.stringify([plan.props, plan.staleDate, input?.url]);
	const staleDate =
		plan.staleDate === null ? undefined : new Date(plan.staleDate);
	// One activity per countdown: the first is kept, any other ended. A tap opens the URL given at
	// start: another URL (the rest of another session) needs a new activity.
	const [current, ...extra] = instances;
	await Promise.all(extra.map((instance) => endNow(instance)));
	const previous = current ? shown.get(current.getId()) : undefined;
	const sameUrl =
		previous === undefined || JSON.parse(previous)[2] === input?.url;
	if (current && sameUrl) {
		if (previous !== signature) {
			await current.update(plan.props, staleDate);
			shown.set(current.getId(), signature);
		}
	} else {
		if (current) await endNow(current);
		const activity = factory.start(plan.props, input?.url, staleDate);
		shown.set(activity.getId(), signature);
	}

	if (plan.reviewAt !== null) {
		// At the end, in the foreground: "terminé", then removed. In the background the system marks it
		// stale at the same instant, and the next launch or return to the app ends it.
		reviews[kind] = setTimeout(
			() => schedule(kind),
			Math.max(0, plan.reviewAt - Date.now()) + 250,
		);
	}
}

async function endNow(instance: LiveActivity<ActivityProps>) {
	shown.delete(instance.getId());
	await instance.end("immediate");
}

function schedule(kind: ActivityKind) {
	queues[kind] = queues[kind]
		.then(hydrate)
		.then(() => apply(kind))
		.catch((error) => console.warn("Live Activity:", error));
	return queues[kind];
}

/**
 * Shows this countdown in its activity, or ends the activity when it is null. Called with every change
 * of the countdown; never throws.
 */
export function syncLiveActivity(
	kind: ActivityKind,
	input: ActivityInput | null,
) {
	if (!liveActivitiesAvailable()) return Promise.resolve();
	touched.add(kind);
	if (input) inputs[kind] = input;
	else delete inputs[kind];
	hydrate()
		.then(persistInputs)
		.catch((error) => console.warn("Live Activity:", error));
	return schedule(kind);
}

/**
 * At launch, and each time the app comes back: activities left by a previous run are redrawn from what
 * was kept, ended when their countdown is over or unknown.
 */
export function startLiveActivities() {
	if (started || !liveActivitiesAvailable()) return;
	started = true;
	for (const kind of ACTIVITY_KINDS) schedule(kind);
	AppState.addEventListener("change", (state) => {
		if (state !== "active") return;
		for (const kind of ACTIVITY_KINDS) schedule(kind);
	});
}
