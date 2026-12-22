// Indicators of the journal (ADR-0003): what the user chooses to note, defined by them. This module
// holds their shape, the neutral models offered when creating one, how they are grouped on screen and
// the validation of the form that creates or edits one, and the days an indicator with a condition is
// asked. Pure, unit-tested with `npm test`.
import { mondayOf } from "./dates.ts";

export type IndicatorKind = "scale" | "number" | "yes_no" | "choice";
export type IndicatorCadence = "daily" | "weekly" | "periodic";

/** A periodic indicator's interval when the form starts: about a month */
export const DEFAULT_INTERVAL_DAYS = 28;
export const MIN_INTERVAL_DAYS = 2;
export const MAX_INTERVAL_DAYS = 365;

/** The columns of an indicator the journal reads (a database row fits) */
export type Indicator = {
	id: string;
	name: string;
	kind: IndicatorKind;
	min_value: number | null;
	max_value: number | null;
	unit: string | null;
	choices: string[];
	group_name: string | null;
	cadence: IndicatorCadence;
	/** A periodic indicator: noted every n days (missing or null for the others) */
	interval_days?: number | null;
	/** null: neither direction is better */
	lower_is_better: boolean | null;
	position: number;
	archived_at: string | null;
	/** Shown first on the Progression screen and in the day-by-day view, two at most */
	pinned: boolean;
	/** A choice indicator whose entries hold several choices (missing: false) */
	multiple?: boolean;
	/** Asked only on the days a session of this program day was done (missing: always asked) */
	ask_after_program_day_id?: string | null;
	/** Asked only on the days this yes / no indicator is « oui » (missing: always asked) */
	ask_if_indicator_id?: string | null;
	/** Asked only on the days with a session (missing: always asked) */
	ask_on_session_day?: boolean;
	/** Asked only from this local day on, and up to that one (missing or null: no limit) */
	ask_from?: string | null;
	ask_until?: string | null;
	/** The user's own explanation of the name, behind the « i » (missing or null: no help) */
	help?: string | null;
};

/** What the user decides about an indicator: everything but its id, position and archive state */
export type IndicatorValues = Pick<
	Indicator,
	| "name"
	| "kind"
	| "min_value"
	| "max_value"
	| "unit"
	| "choices"
	| "group_name"
	| "cadence"
	| "interval_days"
	| "lower_is_better"
	| "pinned"
	| "multiple"
	| "ask_after_program_day_id"
	| "ask_if_indicator_id"
	| "ask_on_session_day"
	| "ask_from"
	| "ask_until"
	| "help"
>;

/** The form of an indicator: every field as typed */
export type IndicatorDraft = {
	name: string;
	kind: IndicatorKind;
	min: string;
	max: string;
	unit: string;
	choices: string[];
	groupName: string;
	cadence: IndicatorCadence;
	/** A periodic indicator: every how many days, as typed */
	intervalDays: string;
	lowerIsBetter: boolean | null;
	pinned: boolean;
	/** A choice: several boxes can be ticked */
	multiple: boolean;
	/** Asked only after a session of this program day, or when this yes / no indicator is « oui » */
	askAfterProgramDayId: string | null;
	askIfIndicatorId: string | null;
	/** Asked only on the days with a session */
	askOnSessionDay: boolean;
	/** Asked only between these local days, each optional */
	askFrom: string | null;
	askUntil: string | null;
	/** The help shown behind the « i », as typed */
	help: string;
};

export const KIND_LABELS: Record<IndicatorKind, string> = {
	scale: "Note",
	number: "Nombre",
	yes_no: "Oui / Non",
	choice: "Choix",
};

export const NAME_MAX_LENGTH = 60;
export const UNIT_MAX_LENGTH = 12;
export const GROUP_MAX_LENGTH = 40;
export const HELP_MAX_LENGTH = 500;
export const MAX_CHOICES = 12;
/** A scale is entered as one row of values: at most 21 of them (0 to 20) */
export const MAX_SCALE_SPAN = 20;
/** Pinned indicators: more would no longer stand out */
export const MAX_PINNED = 2;

export function emptyDraft(kind: IndicatorKind = "scale"): IndicatorDraft {
	return {
		name: "",
		kind,
		min: kind === "scale" ? "0" : "",
		max: kind === "scale" ? "10" : "",
		unit: "",
		choices: ["", ""],
		groupName: "",
		cadence: "daily",
		intervalDays: String(DEFAULT_INTERVAL_DAYS),
		lowerIsBetter: null,
		pinned: false,
		multiple: false,
		askAfterProgramDayId: null,
		askIfIndicatorId: null,
		askOnSessionDay: false,
		askFrom: null,
		askUntil: null,
		help: "",
	};
}

/** "chaque jour", "chaque semaine", "tous les 28 jours" */
export function cadenceText(
	indicator: Pick<Indicator, "cadence" | "interval_days">,
): string {
	if (indicator.cadence === "weekly") return "chaque semaine";
	if (indicator.cadence === "periodic") {
		return `tous les ${indicator.interval_days ?? DEFAULT_INTERVAL_DAYS} jours`;
	}
	return "chaque jour";
}

// Neutral starting points, offered when the journal is empty or when creating an indicator. The user
// renames and adjusts them freely; anything more specific is theirs to define.
export const INDICATOR_TEMPLATES: IndicatorDraft[] = [
	{ ...emptyDraft("scale"), name: "Douleur", lowerIsBetter: true },
	{ ...emptyDraft("number"), name: "Sommeil", unit: "h", lowerIsBetter: false },
	{ ...emptyDraft("scale"), name: "Stress", lowerIsBetter: true },
	{ ...emptyDraft("scale"), name: "Énergie", lowerIsBetter: false },
];

export function draftFromIndicator(indicator: Indicator): IndicatorDraft {
	const text = (value: number | null) =>
		value === null ? "" : String(value).replace(".", ",");
	return {
		name: indicator.name,
		kind: indicator.kind,
		min: text(indicator.min_value),
		max: text(indicator.max_value),
		unit: indicator.unit ?? "",
		choices: indicator.kind === "choice" ? [...indicator.choices] : ["", ""],
		groupName: indicator.group_name ?? "",
		cadence: indicator.cadence,
		intervalDays: String(indicator.interval_days ?? DEFAULT_INTERVAL_DAYS),
		lowerIsBetter: indicator.lower_is_better,
		pinned: indicator.pinned,
		multiple: indicator.kind === "choice" && indicator.multiple === true,
		askAfterProgramDayId: indicator.ask_after_program_day_id ?? null,
		askIfIndicatorId: indicator.ask_if_indicator_id ?? null,
		askOnSessionDay: indicator.ask_on_session_day === true,
		askFrom: indicator.ask_from ?? null,
		askUntil: indicator.ask_until ?? null,
		help: indicator.help ?? "",
	};
}

// "7,5" and "7.5" are both accepted; empty is null
function parseBound(value: string): number | null | "invalid" {
	const trimmed = value.trim().replace(",", ".");
	if (trimmed === "") return null;
	const parsed = Number(trimmed);
	return Number.isFinite(parsed) ? parsed : "invalid";
}

/** The field of the form a problem concerns */
export type DraftField =
	| "name"
	| "bounds"
	| "unit"
	| "choices"
	| "groupName"
	| "interval"
	| "window"
	| "help";

export type DraftResult =
	| { ok: true; values: IndicatorValues }
	| { ok: false; message: string; field: DraftField };

/** Checks the form and returns the columns to write, or the sentence to show */
export function validateDraft(draft: IndicatorDraft): DraftResult {
	const fail = (message: string, field: DraftField): DraftResult => ({
		ok: false,
		message,
		field,
	});

	const name = draft.name.trim();
	if (name === "") return fail("Donne-lui un nom.", "name");
	if (name.length > NAME_MAX_LENGTH) {
		return fail(`Le nom fait au plus ${NAME_MAX_LENGTH} caractères.`, "name");
	}
	const groupName = draft.groupName.trim();
	if (groupName.length > GROUP_MAX_LENGTH) {
		return fail(
			`Le groupe fait au plus ${GROUP_MAX_LENGTH} caractères.`,
			"groupName",
		);
	}

	const help = draft.help.trim();
	if (help.length > HELP_MAX_LENGTH) {
		return fail(`L’aide fait au plus ${HELP_MAX_LENGTH} caractères.`, "help");
	}

	if (draft.askFrom && draft.askUntil && draft.askUntil < draft.askFrom) {
		return fail("La fin de la période vient après son début.", "window");
	}

	let intervalDays: number | null = null;
	if (draft.cadence === "periodic") {
		const parsed = Number(draft.intervalDays.trim());
		if (
			!Number.isInteger(parsed) ||
			parsed < MIN_INTERVAL_DAYS ||
			parsed > MAX_INTERVAL_DAYS
		) {
			return fail(
				`Indique tous les combien de jours, de ${MIN_INTERVAL_DAYS} à ${MAX_INTERVAL_DAYS}.`,
				"interval",
			);
		}
		intervalDays = parsed;
	}

	const values: IndicatorValues = {
		name,
		kind: draft.kind,
		min_value: null,
		max_value: null,
		unit: null,
		choices: [],
		group_name: groupName === "" ? null : groupName,
		cadence: draft.cadence,
		interval_days: intervalDays,
		lower_is_better: draft.kind === "choice" ? null : draft.lowerIsBetter,
		pinned: draft.pinned,
		multiple: draft.kind === "choice" && draft.multiple,
		// One condition at most, a program day first; a periodic check has none (it is never missing)
		ask_after_program_day_id:
			draft.cadence === "periodic" ? null : draft.askAfterProgramDayId,
		ask_if_indicator_id:
			draft.cadence === "periodic" || draft.askAfterProgramDayId
				? null
				: draft.askIfIndicatorId,
		ask_on_session_day:
			draft.cadence !== "periodic" &&
			!draft.askAfterProgramDayId &&
			!draft.askIfIndicatorId &&
			draft.askOnSessionDay,
		// A period applies to every cadence
		ask_from: draft.askFrom,
		ask_until: draft.askUntil,
		help: help === "" ? null : help,
	};

	if (draft.kind === "scale") {
		const min = parseBound(draft.min);
		const max = parseBound(draft.max);
		if (typeof min !== "number" || typeof max !== "number") {
			return fail("Une note a un minimum et un maximum.", "bounds");
		}
		if (!Number.isInteger(min) || !Number.isInteger(max)) {
			return fail("Les bornes d’une note sont des nombres entiers.", "bounds");
		}
		if (max <= min) {
			return fail("Le maximum doit dépasser le minimum.", "bounds");
		}
		if (max - min > MAX_SCALE_SPAN) {
			return fail(
				`Une note couvre au plus ${MAX_SCALE_SPAN + 1} valeurs. Pour une plage plus large, choisis « Nombre ».`,
				"bounds",
			);
		}
		return { ok: true, values: { ...values, min_value: min, max_value: max } };
	}

	if (draft.kind === "number") {
		const min = parseBound(draft.min);
		const max = parseBound(draft.max);
		if (min === "invalid" || max === "invalid") {
			return fail("Les bornes doivent être des nombres.", "bounds");
		}
		if (min !== null && max !== null && max <= min) {
			return fail("Le maximum doit dépasser le minimum.", "bounds");
		}
		const unit = draft.unit.trim();
		if (unit.length > UNIT_MAX_LENGTH) {
			return fail(
				`L’unité fait au plus ${UNIT_MAX_LENGTH} caractères.`,
				"unit",
			);
		}
		return {
			ok: true,
			values: {
				...values,
				min_value: min,
				max_value: max,
				unit: unit === "" ? null : unit,
			},
		};
	}

	if (draft.kind === "choice") {
		const choices = draft.choices
			.map((choice) => choice.trim())
			.filter(Boolean);
		if (choices.length < 2)
			return fail("Propose au moins deux choix.", "choices");
		if (choices.length > MAX_CHOICES) {
			return fail(`Propose au plus ${MAX_CHOICES} choix.`, "choices");
		}
		const seen = new Set(choices.map((choice) => choice.toLowerCase()));
		if (seen.size !== choices.length) {
			return fail("Deux choix portent le même nom.", "choices");
		}
		return { ok: true, values: { ...values, choices } };
	}

	return { ok: true, values };
}

/** The help to show behind the « i » of an indicator, or null when there is none */
export function indicatorHelp(
	indicator: Pick<Indicator, "help">,
): string | null {
	const help = indicator.help?.trim() ?? "";
	return help === "" ? null : help;
}

/** Indicators still entered in the journal, in their order */
export function activeIndicators<T extends Indicator>(indicators: T[]): T[] {
	return indicators
		.filter((indicator) => indicator.archived_at === null)
		.sort(byPosition);
}

/** What tells an indicator's place in the day, both read from what the user already sets */
type PlaceShape = {
	id: string;
	ask_if_indicator_id?: string | null;
	group_name?: string | null;
	ask_on_session_day?: boolean;
	ask_after_program_day_id?: string | null;
};

// A group named « … · facultatif » holds details: its name is the setting, so it needs no column
const OPTIONAL_GROUP = /^(.+?)\s*·\s*facultatif$/i;

/**
 * Whether an indicator is a detail the user may add: its group ends with « · facultatif ». Folded in
 * the journal, always editable, it is never missing: no counter, reminder or complete day reads it.
 */
export function isOptional(indicator: Pick<PlaceShape, "group_name">): boolean {
	return OPTIONAL_GROUP.test(indicator.group_name?.trim() ?? "");
}

/** A group's name as the journal shows it, without « · facultatif » */
export function groupLabel(name: string | null | undefined): string | null {
	const trimmed = name?.trim() ?? "";
	return trimmed.match(OPTIONAL_GROUP)?.[1] ?? (trimmed || null);
}

/**
 * Whether an indicator belongs to the evening: asked because of the day's sessions, or in a group
 * named « Soir… » or « Jours de séance »; one that depends on another's answer (among `all`) goes with
 * it. The others are asked in the morning.
 */
export function isEvening(
	indicator: PlaceShape,
	all: PlaceShape[] = [],
): boolean {
	// The database refuses a chain of conditions that comes back on itself; stay safe anyway
	const seen = new Set<string>();
	let current: PlaceShape | undefined = indicator;
	while (current && !seen.has(current.id)) {
		if (current.ask_on_session_day || current.ask_after_program_day_id) {
			return true;
		}
		const group = groupLabel(current.group_name)?.toLowerCase() ?? "";
		if (group.startsWith("soir") || group === "jours de séance") return true;
		seen.add(current.id);
		const parentId: string | null | undefined = current.ask_if_indicator_id;
		current = parentId ? all.find((item) => item.id === parentId) : undefined;
	}
	return false;
}

/**
 * The indicators expected every day or every week: what "journal complete" counts. A periodic one is
 * noted when its day comes and never makes the journal incomplete (nor a reminder), nor does an
 * optional one.
 */
export function routineIndicators<
	T extends Pick<Indicator, "cadence"> & Pick<PlaceShape, "group_name">,
>(indicators: T[]): T[] {
	return indicators.filter(
		(indicator) => indicator.cadence !== "periodic" && !isOptional(indicator),
	);
}

/** The columns of an indicator its condition and its period read */
export type AskShape = Pick<Indicator, "id" | "cadence"> &
	Pick<
		Partial<Indicator>,
		| "ask_after_program_day_id"
		| "ask_if_indicator_id"
		| "ask_on_session_day"
		| "ask_from"
		| "ask_until"
	>;

/**
 * What a condition reads on a day: the sessions (SessionFact fits; a session on the day, done or in
 * progress, makes it a session day) and the journal's entries
 */
export type AskContext = {
	sessions: { programDayId: string | null; day: string; done: boolean }[];
	entries: {
		indicator_id: string;
		entry_date: string;
		value_number: number | null;
	}[];
};

/** Whether an indicator has a condition: asked only on some days */
export const isConditional = (indicator: AskShape) =>
	Boolean(
		indicator.ask_after_program_day_id ||
			indicator.ask_if_indicator_id ||
			indicator.ask_on_session_day,
	);

/** Whether an indicator is only asked during a period */
export const hasWindow = (
	indicator: Pick<AskShape, "ask_from" | "ask_until">,
) => Boolean(indicator.ask_from || indicator.ask_until);

/** Whether a day is inside an indicator's period, both ends included (no period: every day) */
export function inWindow(
	indicator: Pick<AskShape, "ask_from" | "ask_until">,
	day: string,
): boolean {
	if (indicator.ask_from && day < indicator.ask_from) return false;
	if (indicator.ask_until && day > indicator.ask_until) return false;
	return true;
}

/**
 * Whether an indicator is asked on a day. Without a condition nor a period, always. Outside its
 * period, never (a weekly indicator: the day shown is compared, not its Monday). After a program day:
 * once a session of that day is done on that day (a weekly indicator: on a day of its week up to that
 * day). On a session day: once a session, done or in progress, is on that day (or its week up to it).
 * After a yes / no indicator: once it is « oui » for that day; not answered yet, not asked. A value
 * already noted keeps the indicator shown. Elsewhere it is neither shown nor missing.
 */
export function isAsked(
	indicator: AskShape,
	day: string,
	ctx: AskContext,
): boolean {
	if (!isConditional(indicator) && !hasWindow(indicator)) return true;
	const weekly = indicator.cadence === "weekly";
	const own = weekly ? mondayOf(day) : day;
	if (
		ctx.entries.some(
			(entry) =>
				entry.indicator_id === indicator.id && entry.entry_date === own,
		)
	) {
		return true;
	}
	if (!inWindow(indicator, day)) return false;
	if (!isConditional(indicator)) return true;
	// The days the condition can hold on: the day, or its week up to it
	const inScope = (key: string) =>
		weekly ? key >= own && key <= day : key === day;
	if (indicator.ask_on_session_day) {
		return ctx.sessions.some((session) => inScope(session.day));
	}
	if (indicator.ask_after_program_day_id) {
		return ctx.sessions.some(
			(session) =>
				session.done &&
				session.programDayId === indicator.ask_after_program_day_id &&
				inScope(session.day),
		);
	}
	return ctx.entries.some(
		(entry) =>
			entry.indicator_id === indicator.ask_if_indicator_id &&
			entry.value_number === 1 &&
			inScope(entry.entry_date),
	);
}

/** The indicators asked on a day, in their order */
export function askedIndicators<T extends AskShape>(
	indicators: T[],
	day: string,
	ctx: AskContext,
): T[] {
	return indicators.filter((indicator) => isAsked(indicator, day, ctx));
}

/**
 * "après une séance de « Jour 1 »", "les jours de séance", "quand « Indicateur A » vaut oui"; null
 * without a condition
 */
export function conditionText(
	indicator: AskShape,
	names: {
		days: { id: string; name: string }[];
		indicators: { id: string; name: string }[];
	},
): string | null {
	if (indicator.ask_after_program_day_id) {
		const name =
			names.days.find((day) => day.id === indicator.ask_after_program_day_id)
				?.name ?? "?";
		return `après une séance de « ${name} »`;
	}
	if (indicator.ask_on_session_day) return "les jours de séance";
	if (indicator.ask_if_indicator_id) {
		const name =
			names.indicators.find((item) => item.id === indicator.ask_if_indicator_id)
				?.name ?? "?";
		return `quand « ${name} » vaut oui`;
	}
	return null;
}

/**
 * "du 3 déc. au 10 déc.", "à partir du 3 déc.", "jusqu’au 10 déc."; null without a period. `format`
 * writes a day (shortDay of lib/pathway/explain.ts on screen).
 */
export function windowText(
	indicator: Pick<AskShape, "ask_from" | "ask_until">,
	format: (day: string) => string,
): string | null {
	const from = indicator.ask_from;
	const until = indicator.ask_until;
	if (from && until) return `du ${format(from)} au ${format(until)}`;
	if (from) return `à partir du ${format(from)}`;
	if (until) return `jusqu’au ${format(until)}`;
	return null;
}

/** The pinned indicators still entered, in their order, two at most */
export function pinnedIndicators<T extends Indicator>(indicators: T[]): T[] {
	return activeIndicators(indicators)
		.filter((indicator) => indicator.pinned)
		.slice(0, MAX_PINNED);
}

/**
 * The changes that archive an indicator or bring it back. An archived indicator is no longer entered,
 * so it is unpinned; one brought back stays pinned only while fewer than two others are, so restoring
 * never makes a third pinned indicator that the screens would silently leave out.
 */
export function archiveChanges(
	indicator: Pick<Indicator, "pinned">,
	archived: boolean,
	/** Other pinned indicators (`pinnedIndicators` without this one) */
	pinnedOthers: number,
): { archived_at: string | null; pinned: boolean } {
	if (archived) {
		return { archived_at: new Date().toISOString(), pinned: false };
	}
	return {
		archived_at: null,
		pinned: indicator.pinned && pinnedOthers < MAX_PINNED,
	};
}

export function byPosition(
	a: Pick<Indicator, "position" | "name">,
	b: Pick<Indicator, "position" | "name">,
) {
	return a.position - b.position || a.name.localeCompare(b.name);
}

export type IndicatorGroup<T extends Indicator> = {
	/** null: indicators without a group */
	name: string | null;
	indicators: T[];
};

/**
 * Indicators by group, each group placed where its first indicator stands and the indicators of a
 * group kept in their order.
 */
export function groupIndicators<T extends Indicator>(
	indicators: T[],
): IndicatorGroup<T>[] {
	const groups: IndicatorGroup<T>[] = [];
	for (const indicator of [...indicators].sort(byPosition)) {
		const name = indicator.group_name?.trim() || null;
		const group = groups.find((g) => g.name === name);
		if (group) group.indicators.push(indicator);
		else groups.push({ name, indicators: [indicator] });
	}
	return groups;
}

/** Ids in a new order after moving one of them up (-1) or down (1); null when it cannot move */
export function moveInOrder(
	ids: string[],
	id: string,
	offset: -1 | 1,
): string[] | null {
	const from = ids.indexOf(id);
	const to = from + offset;
	if (from < 0 || to < 0 || to >= ids.length) return null;
	const next = [...ids];
	[next[from], next[to]] = [next[to], next[from]];
	return next;
}
