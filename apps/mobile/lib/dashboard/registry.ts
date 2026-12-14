// The home screen as widgets: each block says when it has something to show and how much it matters
// now, from data the screen already read. The resolution puts a triggered watch rule first, then ONE
// main action (the routines of the day when the user has days done n times a day, else the next
// session), then three other widgets at most, unless the user arranged them (« Personnaliser
// l’accueil »). To add a widget: an id here, its definition in WIDGETS, its component in
// components/home-widgets.tsx. Pure, unit-tested with `npm test`.
import {
	compareWindows,
	seriesOf,
	type Comparison,
} from "../journal/aggregates.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { Milestone } from "../motivation/milestones.ts";
import type { PersonalRecord } from "../motivation/records.ts";
import type { Regularity } from "../motivation/regularity.ts";
import { isDone, type StageEvaluation } from "../pathway/criteria.ts";
import type { HomePlan } from "../pathway/home.ts";
import type { DayKey } from "../pathway/model.ts";
import type { Proposal } from "../pathway/proposal.ts";
import type { DayStatus } from "../pathway/streaks.ts";

export type WidgetId =
	/** The watch rules of a pathway that hold: an alert, or a proposal to step back */
	| "watch_alerts"
	/** « Aujourd’hui »: the days done n times a day and the journal of the day */
	| "today_actions"
	/** The active program's next day, for its days without a cadence */
	| "next_session"
	/** « Cette semaine »: the days done n times a week */
	| "week_schedule"
	/** The main pathway's current stage, what is left to pass it, and the other tracks */
	| "stage_progress"
	/** « Mes sensations »: the pinned indicators and their last 7 days */
	| "pinned_indicators"
	/** The seven days of the week and the regularity against what the plan expects */
	| "regularity"
	/** « Jalons franchis »: the stages passed and the goals achieved lately */
	| "milestones"
	/** « Records »: the personal records set lately */
	| "records";

export type WidgetSlot = "alert" | "primary" | "secondary";

/** A followed pathway as the home screen computes it (a PathwayWithOverview fits) */
export type DashboardPathway = {
	overview: { evaluation: StageEvaluation | null; proposal: Proposal | null };
};

/** Everything the widgets decide from, already read and computed by the screen */
export type DashboardContext = {
	today: DayKey;
	plan: HomePlan;
	/** The main pathway first, then the tracks */
	pathways: DashboardPathway[];
	/** The pinned indicators still entered, in their order */
	pinned: Indicator[];
	statuses: DayStatus[];
	/** The regularity against what the plan expects (lib/motivation/regularity.ts) */
	regularity: Regularity;
	/** The milestones of the last RECENT_DAYS days, newest first */
	milestones: Milestone[];
	/** The records set in the last RECENT_DAYS days, newest first */
	records: PersonalRecord[];
};

/** How recent a milestone or a record must be for its widget to show */
export const RECENT_DAYS = 14;

export type WidgetDefinition = {
	id: WidgetId;
	/** Its name in « Personnaliser l’accueil » */
	title: string;
	slot: WidgetSlot;
	/** Whether the widget has something to show now */
	isAvailable: (ctx: DashboardContext) => boolean;
	/** How much it matters now, 0 to 100: the default order of the other widgets */
	defaultPriority: (ctx: DashboardContext) => number;
	/** False: the user cannot hide it (the watch rules) */
	dismissible: boolean;
};

/** A proposal that asks to look at something: an alert or a step back */
export const isWatchProposal = (proposal: Proposal | null) =>
	proposal?.kind === "alert" || proposal?.kind === "retreat";

export const WIDGETS: WidgetDefinition[] = [
	{
		id: "watch_alerts",
		title: "Points de vigilance",
		slot: "alert",
		isAvailable: (ctx) =>
			ctx.pathways.some((item) => isWatchProposal(item.overview.proposal)),
		defaultPriority: () => 100,
		dismissible: false,
	},
	{
		id: "today_actions",
		title: "Aujourd’hui",
		slot: "primary",
		isAvailable: (ctx) => ctx.plan.today.total > 0,
		defaultPriority: (ctx) => (ctx.plan.daily.length > 0 ? 90 : 75),
		dismissible: true,
	},
	{
		id: "next_session",
		title: "Prochaine séance",
		slot: "primary",
		isAvailable: (ctx) => ctx.plan.next !== null,
		defaultPriority: () => 65,
		dismissible: true,
	},
	{
		id: "week_schedule",
		title: "Cette semaine",
		slot: "secondary",
		isAvailable: (ctx) => ctx.plan.weekly.length > 0,
		defaultPriority: () => 70,
		dismissible: true,
	},
	{
		id: "stage_progress",
		title: "Mon parcours",
		slot: "secondary",
		isAvailable: (ctx) => ctx.pathways.length > 0,
		defaultPriority: () => 80,
		dismissible: true,
	},
	{
		id: "pinned_indicators",
		title: "Mes sensations",
		slot: "secondary",
		isAvailable: (ctx) => ctx.pinned.length > 0,
		defaultPriority: () => 60,
		dismissible: true,
	},
	{
		id: "regularity",
		title: "Régularité",
		slot: "secondary",
		isAvailable: () => true,
		defaultPriority: () => 50,
		dismissible: true,
	},
	{
		id: "milestones",
		title: "Jalons franchis",
		slot: "secondary",
		isAvailable: (ctx) => ctx.milestones.length > 0,
		defaultPriority: () => 62,
		dismissible: true,
	},
	{
		id: "records",
		title: "Records",
		slot: "secondary",
		isAvailable: (ctx) => ctx.records.length > 0,
		defaultPriority: () => 55,
		dismissible: true,
	},
];

export const widgetOf = (id: WidgetId) =>
	WIDGETS.find((widget) => widget.id === id) as WidgetDefinition;

export const isWidgetId = (value: unknown): value is WidgetId =>
	WIDGETS.some((widget) => widget.id === value);

/** How many other widgets the home screen shows until the user arranges them */
export const DEFAULT_SECONDARY = 3;

/** What the user chose in « Personnaliser l’accueil », kept on the device */
export type HomeLayout = {
	/** The other widgets in the user's order; null until the user arranges them */
	order: WidgetId[] | null;
	hidden: WidgetId[];
};

export const DEFAULT_LAYOUT: HomeLayout = { order: null, hidden: [] };

export type ResolvedDashboard = {
	alert: WidgetId | null;
	primary: WidgetId | null;
	secondary: WidgetId[];
};

/**
 * The one main action: the routines of the day when the user has days done n times a day, else the
 * next session, else what is due today (the journal), else the week
 */
export function primaryWidget(ctx: DashboardContext): WidgetId | null {
	if (ctx.plan.daily.length > 0) return "today_actions";
	if (ctx.plan.next) return "next_session";
	if (ctx.plan.today.total > 0) return "today_actions";
	if (ctx.plan.weekly.length > 0) return "week_schedule";
	return null;
}

/** The widgets that can be arranged, in the default order of the moment (the main one left out) */
export function arrangeableWidgets(ctx: DashboardContext): WidgetId[] {
	const primary = primaryWidget(ctx);
	return WIDGETS.filter((widget) => widget.dismissible && widget.id !== primary)
		.map((widget, index) => ({ widget, index }))
		.sort(
			(a, b) =>
				b.widget.defaultPriority(ctx) - a.widget.defaultPriority(ctx) ||
				a.index - b.index,
		)
		.map((item) => item.widget.id);
}

export function resolveDashboard(
	ctx: DashboardContext,
	layout: HomeLayout = DEFAULT_LAYOUT,
): ResolvedDashboard {
	const alert = widgetOf("watch_alerts").isAvailable(ctx)
		? "watch_alerts"
		: null;
	const primary = primaryWidget(ctx);
	const hidden = new Set(layout.hidden);
	const byDefault = arrangeableWidgets(ctx);
	const candidates = (
		layout.order
			? [
					...layout.order.filter((id) => byDefault.includes(id)),
					// A widget the user has not arranged yet comes after the others
					...byDefault.filter((id) => !layout.order?.includes(id)),
				]
			: byDefault
	).filter((id) => !hidden.has(id) && widgetOf(id).isAvailable(ctx));
	return {
		alert,
		primary,
		secondary: layout.order
			? candidates
			: candidates.slice(0, DEFAULT_SECONDARY),
	};
}

/** The layout once the user moved a widget up (-1) or down (+1) in the list `ids` shows */
export function moveWidget(
	ids: WidgetId[],
	id: WidgetId,
	direction: -1 | 1,
): WidgetId[] {
	const index = ids.indexOf(id);
	const target = index + direction;
	if (index < 0 || target < 0 || target >= ids.length) return ids;
	const next = [...ids];
	[next[index], next[target]] = [next[target], next[index]];
	return next;
}

/** The widgets as « Personnaliser l’accueil » lists them: the user's order, then the others */
export function layoutList(
	ctx: DashboardContext,
	layout: HomeLayout,
): WidgetId[] {
	const byDefault = arrangeableWidgets(ctx);
	if (!layout.order) return byDefault;
	return [
		...layout.order.filter((id) => byDefault.includes(id)),
		...byDefault.filter((id) => !layout.order?.includes(id)),
	];
}

/**
 * The criteria of a stage still to fill, in order: those outside a group, then those of the groups not
 * met yet. What « ce qui reste pour passer » lists.
 */
export function remainingCriteria(
	evaluation: StageEvaluation | null,
): string[] {
	if (!evaluation) return [];
	return [
		...evaluation.advance
			.filter((result) => !isDone(result.status))
			.map((result) => result.rule),
		...evaluation.groups
			.filter((group) => group.status !== "met")
			.map((group) => `${group.group.label ?? "Groupe"} : ${group.text}`),
	];
}

/** A pinned indicator's last 7 days against the 7 before, for a note or a number */
export function pinnedTrend(
	indicator: Pick<Indicator, "id" | "kind" | "cadence">,
	entries: Entry[],
	today: DayKey,
): Comparison | null {
	if (indicator.kind !== "scale" && indicator.kind !== "number") return null;
	// A weekly indicator compares its last four weeks to the four before
	const days = indicator.cadence === "weekly" ? 28 : 7;
	return compareWindows(seriesOf(entries, indicator.id, null), today, days);
}

/**
 * The layout the sheet starts from: the user's, or the one shown by default made explicit (the widgets
 * past the first three hidden), so a first change keeps what the screen showed
 */
export function editableLayout(
	ctx: DashboardContext,
	layout: HomeLayout,
): HomeLayout {
	if (layout.order) return layout;
	const list = layoutList(ctx, layout);
	const shown = resolveDashboard(ctx, layout).secondary;
	return {
		order: list,
		hidden: [
			...layout.hidden,
			...list.filter(
				(id) =>
					!layout.hidden.includes(id) &&
					widgetOf(id).isAvailable(ctx) &&
					!shown.includes(id),
			),
		],
	};
}

/**
 * The saved order once the widgets the sheet lists (`ids`, in their new order) are put back: each
 * takes the next of their places, and a widget the sheet leaves out (the main action of the moment)
 * keeps its own. Widgets never saved come last.
 */
export function mergeOrder(
	saved: WidgetId[] | null,
	ids: WidgetId[],
): WidgetId[] {
	const queue = [...ids];
	const kept = (saved ?? []).map((id) =>
		ids.includes(id) ? (queue.shift() as WidgetId) : id,
	);
	return [...kept, ...queue];
}
