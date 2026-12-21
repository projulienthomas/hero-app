// « Vue détaillée », one level under « Aujourd’hui », as widgets: each block says when it has something
// to show and how much it matters now, from data the screen already read. They come by priority, unless
// the user arranged them (« Personnaliser »). What to do now, and the watch rules that hold, are on
// « Aujourd’hui » itself (lib/pathway/home.ts). To add a widget: an id here, its definition in WIDGETS,
// its component in components/home-widgets.tsx. Pure, unit-tested with `npm test`.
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
import type { DayKey } from "../pathway/model.ts";
import type { Proposal } from "../pathway/proposal.ts";
import type { DayStatus } from "../pathway/streaks.ts";

export type WidgetId =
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

/** A followed pathway as the screen computes it (a PathwayWithOverview fits) */
export type DashboardPathway = {
	overview: { evaluation: StageEvaluation | null; proposal: Proposal | null };
};

/** Everything the widgets decide from, already read and computed by the screen */
export type DashboardContext = {
	today: DayKey;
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
	/** Its name in « Personnaliser » */
	title: string;
	/** Whether the widget has something to show now */
	isAvailable: (ctx: DashboardContext) => boolean;
	/** How much it matters now, 0 to 100: the default order */
	defaultPriority: (ctx: DashboardContext) => number;
};

/** A proposal that asks to look at something: an alert or a step back */
export const isWatchProposal = (proposal: Proposal | null) =>
	proposal?.kind === "alert" || proposal?.kind === "retreat";

export const WIDGETS: WidgetDefinition[] = [
	{
		id: "stage_progress",
		title: "Mon programme",
		isAvailable: (ctx) => ctx.pathways.length > 0,
		defaultPriority: () => 80,
	},
	{
		id: "pinned_indicators",
		title: "Mes sensations",
		isAvailable: (ctx) => ctx.pinned.length > 0,
		defaultPriority: () => 60,
	},
	{
		id: "regularity",
		title: "Régularité",
		isAvailable: () => true,
		defaultPriority: () => 50,
	},
	{
		id: "milestones",
		title: "Jalons franchis",
		isAvailable: (ctx) => ctx.milestones.length > 0,
		defaultPriority: () => 62,
	},
	{
		id: "records",
		title: "Records",
		isAvailable: (ctx) => ctx.records.length > 0,
		defaultPriority: () => 55,
	},
];

export const widgetOf = (id: WidgetId) =>
	WIDGETS.find((widget) => widget.id === id) as WidgetDefinition;

export const isWidgetId = (value: unknown): value is WidgetId =>
	WIDGETS.some((widget) => widget.id === value);

/** What the user chose in « Personnaliser », kept on the device */
export type HomeLayout = {
	/** The widgets in the user's order; null until the user arranges them */
	order: WidgetId[] | null;
	hidden: WidgetId[];
};

export const DEFAULT_LAYOUT: HomeLayout = { order: null, hidden: [] };

/** Every widget, in the default order of the moment */
export function arrangeableWidgets(ctx: DashboardContext): WidgetId[] {
	return WIDGETS.map((widget, index) => ({ widget, index }))
		.sort(
			(a, b) =>
				b.widget.defaultPriority(ctx) - a.widget.defaultPriority(ctx) ||
				a.index - b.index,
		)
		.map((item) => item.widget.id);
}

/** The widgets to show now, in order */
export function resolveDashboard(
	ctx: DashboardContext,
	layout: HomeLayout = DEFAULT_LAYOUT,
): WidgetId[] {
	return layoutList(ctx, layout).filter(
		(id) => !layout.hidden.includes(id) && widgetOf(id).isAvailable(ctx),
	);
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

/** The widgets as « Personnaliser » lists them: the user's order, then the others */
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
