// « Résumé de la semaine »: seven days in plain text, compact and stable, to copy or share with a coach
// or into a chat. Where each pathway stands, the daily indicators (average or count of « oui », days
// filled), the watch rules that held and on which days, the sessions of each program day against what
// its cadence expects with the top load per movement and the minutes, the latest weekly or periodic
// values, and a « Remarques : » line left for the user. Only the user's own data and rules, no advice.
// Built from the rows of lib/queries/export-rows.ts. Pure, unit-tested with `npm test`.
import { addDays, dayRange } from "../journal/dates.ts";
import {
	byPosition,
	pinnedIndicators,
	type Indicator,
} from "../journal/indicators.ts";
import {
	choicesOf,
	displayValue,
	formatNumber,
	type Entry,
} from "../journal/values.ts";
import { loadLabel } from "../load-format.ts";
import { isTriggered } from "../pathway/criteria.ts";
import { shortDay } from "../pathway/explain.ts";
import {
	activeDays,
	criteriaDays,
	performanceFacts,
	sessionFacts,
	type DayKey,
} from "../pathway/model.ts";
import {
	currentPathways,
	overviewOf,
	stageLinks,
	type JournalAndSessions,
} from "../pathway/overview.ts";
import {
	periodText,
	type SummaryInput,
	type SummarySession,
} from "./weekly-summary.ts";

/** How many weeks before the current one can be picked */
export const WEEKS_BACK_MAX = 12;
/** How far back a weekly or periodic value is still reported */
const LATEST_VALUE_DAYS = 28;
const WEEK_DAYS = 7;

/** A session with its start, for the minutes (an ExportRows session fits) */
export type WeekSession = SummarySession & { started_at?: string | null };

export type WeekSummaryInput = Omit<
	SummaryInput,
	"today" | "window" | "sessions"
> & {
	/** The last day of the week, the user's local day */
	weekEnd: DayKey;
	sessions: WeekSession[];
};

/** The 7 days ending `weeksBack` weeks before today: 0 is the last 7 days, today included */
export function weekRange(
	today: DayKey,
	weeksBack: number,
): { from: DayKey; to: DayKey } {
	const to = addDays(today, -WEEK_DAYS * weeksBack);
	return { from: addDays(to, -(WEEK_DAYS - 1)), to };
}

/** "7-13 déc.", "30 nov.-6 déc.": a week in a few characters, for the picker */
export function weekLabel(from: DayKey, to: DayKey): string {
	const start = shortDay(from);
	const end = shortDay(to);
	if (from.slice(0, 7) === to.slice(0, 7)) {
		return `${start.split(" ")[0]}-${end}`;
	}
	return `${start}-${end}`;
}

/** "9 déc.", "du 9 au 11 déc.", "du 30 nov. au 2 déc.": days in a row read as one span */
function spanText(from: DayKey, to: DayKey): string {
	if (from === to) return shortDay(from);
	const start =
		from.slice(0, 7) === to.slice(0, 7)
			? shortDay(from).split(" ")[0]
			: shortDay(from);
	return `du ${start} au ${shortDay(to)}`;
}

/** Sorted days as spans: "9 déc., du 11 au 13 déc." */
export function daysText(days: DayKey[]): string {
	const spans: { from: DayKey; to: DayKey }[] = [];
	for (const day of [...days].sort()) {
		const last = spans[spans.length - 1];
		if (last && addDays(last.to, 1) === day) last.to = day;
		else spans.push({ from: day, to: day });
	}
	return spans.map((span) => spanText(span.from, span.to)).join(", ");
}

const rounded = (value: number) => formatNumber(Math.round(value * 10) / 10);

/** A line never breaks: a user's text is kept on its line */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// Pathways ----------------------------------------------------------------------------------------

function journalData(
	input: WeekSummaryInput,
	today: DayKey,
): JournalAndSessions {
	return {
		today,
		indicators: input.indicators,
		entries: input.entries.filter((entry) => entry.entry_date <= today),
		sessions: sessionFacts(input.sessions).filter((fact) => fact.day <= today),
		programDays: criteriaDays(input.programs),
		performances: performanceFacts(
			input.sessions.flatMap((session) =>
				session.logged_exercises.flatMap((exercise) =>
					exercise.movement?.id
						? [
								{
									movement_id: exercise.movement.id,
									session_id: session.id,
									created_at: exercise.created_at,
									sessions: { date_session: session.date_session },
									logged_sets: exercise.logged_sets,
									feel: exercise.feel,
									slot: exercise.slot
										? {
												movement_id: exercise.slot.movement_id,
												tolerance: exercise.slot.tolerance,
											}
										: null,
								},
							]
						: [],
				),
			),
		).filter((fact) => fact.day <= today),
	};
}

/** "Parcours A : étape 2/4 « Étape 2 », jour 12" */
function pathwayLines(input: WeekSummaryInput): string[] {
	const data = journalData(input, input.weekEnd);
	return currentPathways(input.pathways).map((pathway) => {
		const state = overviewOf(pathway, data, {}).state;
		if (state.status === "not_started") return `${pathway.name} : non commencé`;
		if (state.status === "finished") {
			return `${pathway.name} : terminé le ${shortDay(state.finishedOn ?? input.weekEnd)}`;
		}
		const stages = [...pathway.stages].sort((a, b) => a.position - b.position);
		const index = stages.findIndex((stage) => stage.id === state.stageId);
		const position = index >= 0 ? ` ${index + 1}/${stages.length}` : "";
		return `${pathway.name} : étape${position} « ${oneLine(state.stageName ?? "?")} », jour ${state.daysInStage}`;
	});
}

/** The watch rules that held on a day of the week, each with its days; null without any watch rule */
function watchSection(input: WeekSummaryInput, from: DayKey): string[] | null {
	const pathways = currentPathways(input.pathways);
	const hasRules = pathways.some((pathway) =>
		pathway.criteria.some((criterion) => criterion.role === "watch"),
	);
	if (!hasRules) return null;
	const held = new Map<string, { label: string; days: DayKey[] }>();
	for (const day of dayRange(from, input.weekEnd)) {
		const data = journalData(input, day);
		for (const pathway of pathways) {
			const evaluation = overviewOf(pathway, data, {}).evaluation;
			for (const result of evaluation?.watch ?? []) {
				if (!isTriggered(result)) continue;
				const key = `${pathway.id}:${result.criterion.id}`;
				const name = oneLine(result.criterion.label ?? result.rule);
				const label = pathways.length > 1 ? `${name} (${pathway.name})` : name;
				const item = held.get(key) ?? { label, days: [] };
				item.days.push(day);
				held.set(key, item);
			}
		}
	}
	if (held.size === 0) return ["Vigilance : aucune règle déclenchée"];
	return [
		"Vigilance :",
		...[...held.values()].map(
			(item) => `- ${item.label} : ${daysText(item.days)}`,
		),
	];
}

// Journal -----------------------------------------------------------------------------------------

/** "4,2 h (5/7 j)", "3 oui (6/7 j)", "surtout « B » (4/7 j)", "rien de noté (0/7 j)" */
function dailyLine(indicator: Indicator, entries: Entry[]): string {
	const filled = `(${entries.length}/${WEEK_DAYS} j)`;
	const name = oneLine(indicator.name);
	if (entries.length === 0) return `- ${name} : rien de noté ${filled}`;
	if (indicator.kind === "yes_no") {
		const yes = entries.filter((entry) => entry.value_number === 1).length;
		return `- ${name} : ${yes} oui ${filled}`;
	}
	if (indicator.kind === "choice") {
		const counts = new Map<string, number>();
		for (const entry of entries) {
			for (const choice of choicesOf(entry)) {
				counts.set(choice, (counts.get(choice) ?? 0) + 1);
			}
		}
		// The most frequent, ties in the order of the indicator's choices
		const order = (choice: string) => {
			const index = indicator.choices.indexOf(choice);
			return index < 0 ? Number.MAX_SAFE_INTEGER : index;
		};
		const top = [...counts].sort(
			(a, b) => b[1] - a[1] || order(a[0]) - order(b[0]),
		)[0];
		return top
			? `- ${name} : surtout « ${oneLine(top[0])} » ${filled}`
			: `- ${name} : rien de noté ${filled}`;
	}
	const values = entries.flatMap((entry) =>
		entry.value_number === null ? [] : [entry.value_number],
	);
	const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
	const unit = indicator.unit ? ` ${indicator.unit}` : "";
	return `- ${name} : ${rounded(mean)}${unit} ${filled}`;
}

/** The daily indicators, pinned first; null when the user follows none */
function journalSection(
	input: WeekSummaryInput,
	from: DayKey,
): string[] | null {
	const inWeek = (entry: Entry) =>
		entry.entry_date >= from && entry.entry_date <= input.weekEnd;
	const pinned = pinnedIndicators(input.indicators).filter(
		(indicator) => indicator.cadence === "daily",
	);
	const pinnedIds = new Set(pinned.map((indicator) => indicator.id));
	// An archived indicator only when it was noted that week
	const others = [...input.indicators]
		.filter(
			(indicator) =>
				indicator.cadence === "daily" &&
				!pinnedIds.has(indicator.id) &&
				(indicator.archived_at === null ||
					input.entries.some(
						(entry) => entry.indicator_id === indicator.id && inWeek(entry),
					)),
		)
		.sort(byPosition);
	const daily = [...pinned, ...others];
	if (daily.length === 0) return null;
	return [
		"Journal (moyenne sur 7 jours, jours notés) :",
		...daily.map((indicator) =>
			dailyLine(
				indicator,
				input.entries.filter(
					(entry) => entry.indicator_id === indicator.id && inWeek(entry),
				),
			),
		),
	];
}

/** The latest weekly or periodic value of the last 28 days, with its day; null when none */
function latestSection(input: WeekSummaryInput): string[] | null {
	const since = addDays(input.weekEnd, -(LATEST_VALUE_DAYS - 1));
	const lines = [...input.indicators]
		.filter((indicator) => indicator.cadence !== "daily")
		.sort(byPosition)
		.flatMap((indicator) => {
			const latest = input.entries
				.filter(
					(entry) =>
						entry.indicator_id === indicator.id &&
						entry.entry_date >= since &&
						entry.entry_date <= input.weekEnd,
				)
				.sort((a, b) => b.entry_date.localeCompare(a.entry_date))[0];
			if (!latest) return [];
			const value = oneLine(displayValue(indicator, latest));
			if (!value) return [];
			return [
				`- ${oneLine(indicator.name)} : ${value} (${shortDay(latest.entry_date)})`,
			];
		});
	if (lines.length === 0) return null;
	return ["Suivi hebdomadaire et ponctuel (28 derniers jours) :", ...lines];
}

// Sessions ----------------------------------------------------------------------------------------

/** "62,5 kg": the heaviest working set of each movement lifted with a load, in the sessions' order */
function topLoads(
	sessions: WeekSession[],
	loadTypes: Map<string, string>,
): string[] {
	const best = new Map<
		string,
		{ name: string; label: string; weight: number }
	>();
	const ordered = [...sessions].sort((a, b) =>
		a.date_session.localeCompare(b.date_session),
	);
	for (const session of ordered) {
		const exercises = [...session.logged_exercises].sort((a, b) =>
			a.created_at.localeCompare(b.created_at),
		);
		for (const exercise of exercises) {
			const movement = exercise.movement;
			if (!movement || movement.measure === "duration") continue;
			const loadType =
				(movement.id && loadTypes.get(movement.id)) ||
				movement.load_type ||
				"external";
			for (const set of exercise.logged_sets) {
				if (set.kind === "warmup" || set.duration_seconds !== null) continue;
				if (set.weight <= 0) continue;
				const label = loadLabel(set.weight, loadType);
				if (!label) continue;
				const key = movement.id ?? movement.name;
				const current = best.get(key);
				if (!current || set.weight > current.weight) {
					best.set(key, {
						name: current?.name ?? oneLine(movement.name),
						label,
						weight: set.weight,
					});
				}
			}
		}
	}
	return [...best.values()].map((item) => `${item.name} ${item.label}`);
}

/** The minutes of the sessions with a start and an end; null when none has both */
function minutesOf(sessions: WeekSession[]): number | null {
	let total = 0;
	let timed = false;
	for (const session of sessions) {
		if (!session.started_at || !session.ended_at) continue;
		const ms =
			new Date(session.ended_at).getTime() -
			new Date(session.started_at).getTime();
		if (!(ms > 0)) continue;
		total += ms;
		timed = true;
	}
	return timed ? Math.round(total / 60000) : null;
}

/**
 * Each program day done or expected that week: done against what its cadence expects (per day: its
 * count each day; per week: its count, its share when the day became expected during the week), the
 * minutes, and the top load per movement. Then the sessions without a program day.
 */
function sessionsSection(
	input: WeekSummaryInput,
	from: DayKey,
): string[] | null {
	const facts = new Map(
		sessionFacts(input.sessions).map((fact) => [fact.id, fact]),
	);
	const done = input.sessions.filter((session) => {
		const fact = facts.get(session.id);
		return (
			session.is_done &&
			fact !== undefined &&
			fact.day >= from &&
			fact.day <= input.weekEnd
		);
	});
	const loadTypes = new Map(
		(input.movementSettings ?? []).flatMap((setting) =>
			setting.load_type
				? [[setting.movement_id, setting.load_type] as const]
				: [],
		),
	);
	const links = stageLinks(input.pathways, input.weekEnd);
	const expectedDays = new Map(
		activeDays(input.programs, links.stageDays, links.states).map((day) => [
			day.id,
			day,
		]),
	);

	const lines: string[] = [];
	for (const day of criteriaDays(input.programs)) {
		const sessions = done.filter(
			(session) => session.program_day_id === day.id,
		);
		const active = expectedDays.get(day.id);
		let expected: number | null = null;
		if (active && active.cadence !== "free" && active.count !== null) {
			const start =
				active.activeSince !== null && active.activeSince > from
					? active.activeSince
					: from;
			const days =
				start <= input.weekEnd ? dayRange(start, input.weekEnd).length : 0;
			expected =
				active.cadence === "per_day"
					? active.count * days
					: Math.min(
							active.count,
							Math.ceil((active.count * days) / WEEK_DAYS),
						);
			if (expected === 0) expected = null;
		}
		if (sessions.length === 0 && expected === null) continue;
		const count =
			expected === null
				? `${sessions.length} séance${sessions.length > 1 ? "s" : ""}`
				: `${sessions.length}/${expected}`;
		const minutes = minutesOf(sessions);
		const time = minutes === null ? "" : ` · ${minutes} min`;
		lines.push(`- ${oneLine(day.name)} : ${count}${time}`);
		const loads = topLoads(sessions, loadTypes);
		if (loads.length > 0) lines.push(`  Charge max : ${loads.join(" · ")}`);
	}

	// A session of a deleted day, or without a program day
	const known = new Set(criteriaDays(input.programs).map((day) => day.id));
	const free = done.filter(
		(session) =>
			session.program_day_id === null || !known.has(session.program_day_id),
	);
	if (free.length > 0) {
		const minutes = minutesOf(free);
		lines.push(
			`- Hors programme : ${free.length} séance${free.length > 1 ? "s" : ""}${minutes === null ? "" : ` · ${minutes} min`}`,
		);
		const loads = topLoads(free, loadTypes);
		if (loads.length > 0) lines.push(`  Charge max : ${loads.join(" · ")}`);
	}

	if (lines.length === 0) {
		return input.programs.length === 0 ? null : ["Séances : aucune"];
	}
	return ["Séances (faites/prévues) :", ...lines];
}

// The whole text ----------------------------------------------------------------------------------

/** The plain text of the week, ending with « Remarques : » for the user to complete */
export function weekSummaryText(input: WeekSummaryInput): string {
	const from = addDays(input.weekEnd, -(WEEK_DAYS - 1));
	const header = [
		`Résumé de la semaine : ${periodText(from, input.weekEnd)}`,
		...pathwayLines(input),
	];
	const sections = [
		journalSection(input, from),
		watchSection(input, from),
		sessionsSection(input, from),
		latestSection(input),
	].filter((section): section is string[] => section !== null);
	return `${[header, ...sections, ["Remarques :"]]
		.map((lines) => lines.join("\n"))
		.join("\n\n")}\n`;
}
