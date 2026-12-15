// « Copier pour Claude »: a short Markdown summary of the last 7, 14 or 28 days, written to be pasted
// as is into a conversation with a language model. Where each pathway stands (stage, day, criteria
// with their value and state), the watch rules that hold, the changes of stage of the period, the
// regularity, the journal day by day in one table, and the sessions done with their exercises and
// sets. A section with nothing to say is left out. Like the rest of the app, it only puts the user's
// own rules and values into words: no advice. Built from the rows of lib/queries/export-rows.ts.
// Pure, unit-tested with `npm test`.
import { compareToStart, seriesOf } from "../journal/aggregates.ts";
import { addDays, dayRange, mondayOf } from "../journal/dates.ts";
import { byPosition, type Indicator } from "../journal/indicators.ts";
import {
	choicesOf,
	displayValue,
	formatNumber,
	indexEntries,
	type Entry,
} from "../journal/values.ts";
import { loadLabel } from "../load-format.ts";
import { isTriggered, type CriterionResult } from "../pathway/criteria.ts";
import {
	orText,
	plural,
	shortDay,
	stageSummaryText,
} from "../pathway/explain.ts";
import {
	activeDays,
	criteriaDays,
	performanceFacts,
	sessionFacts,
	type CadenceProgram,
	type DayKey,
	type TransitionKind,
} from "../pathway/model.ts";
import { orderedTransitions } from "../pathway/position.ts";
import {
	currentPathways,
	overviewOf,
	stageLinks,
	type PathwayInput,
} from "../pathway/overview.ts";
import {
	activeDayCount,
	adherence,
	dayStatuses,
	streak,
} from "../pathway/streaks.ts";

// How far back the streak looks, as the home screen does
const STREAK_HISTORY_DAYS = 365;

export const SUMMARY_WINDOWS = [7, 14, 28] as const;
export type SummaryWindow = (typeof SUMMARY_WINDOWS)[number];

/** A session as the export reads it, with its id and program day (an ExportRows session fits) */
export type SummarySession = {
	id: string;
	program_day_id: string | null;
	date_session: string;
	ended_at: string | null;
	label: string | null;
	body_weight: number | null;
	comment: string | null;
	is_done: boolean;
	program_day: { name: string; program: { name: string } | null } | null;
	/** Where it was done (ADR-0013); missing in older callers */
	place?: { name: string } | null;
	logged_exercises: {
		created_at: string;
		comment: string | null;
		/** The feel noted, and its slot's tolerance, for a performance criterion « sans dépasser » */
		feel?: unknown;
		/** The slot it was done for, with that slot's movement (ADR-0013) and tolerance; missing in older callers */
		slot?: {
			movement_id?: string;
			movement?: { id?: string; name: string } | null;
			tolerance?: unknown;
		} | null;
		movement: {
			id?: string;
			name: string;
			measure?: string | null;
			load_type?: string | null;
		} | null;
		logged_sets: {
			set_order: number;
			kind: string;
			side: string | null;
			weight: number;
			reps: number;
			duration_seconds: number | null;
		}[];
	}[];
};

export type SummaryInput = {
	/** The last day of the period, the user's local day */
	today: DayKey;
	window: SummaryWindow;
	indicators: Indicator[];
	entries: Entry[];
	/** Every program, archived ones included (an ExportProgram fits) */
	programs: CadenceProgram[];
	sessions: SummarySession[];
	pathways: PathwayInput[];
	/** The user's settings of library movements: their load type wins */
	movementSettings?: { movement_id: string; load_type: string | null }[];
};

const WEEKDAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MONTHS = [
	"janvier",
	"février",
	"mars",
	"avril",
	"mai",
	"juin",
	"juillet",
	"août",
	"septembre",
	"octobre",
	"novembre",
	"décembre",
];

/** "lun. 7 déc." */
function weekdayDay(day: DayKey): string {
	const [year, month, date] = day.split("-").map(Number);
	const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
	return `${WEEKDAYS[weekday]} ${shortDay(day)}`;
}

/** "7 au 13 décembre 2026", "28 novembre au 13 décembre 2026", "28 déc. 2026 au 3 janvier 2027" */
export function periodText(from: DayKey, to: DayKey): string {
	const [fromYear, fromMonth, fromDate] = from.split("-").map(Number);
	const [toYear, toMonth, toDate] = to.split("-").map(Number);
	const first = (date: number) => (date === 1 ? "1er" : String(date));
	const end = `${first(toDate)} ${MONTHS[toMonth - 1]} ${toYear}`;
	if (fromYear !== toYear) {
		return `${first(fromDate)} ${MONTHS[fromMonth - 1]} ${fromYear} au ${end}`;
	}
	if (fromMonth !== toMonth) {
		return `${first(fromDate)} ${MONTHS[fromMonth - 1]} au ${end}`;
	}
	return `${first(fromDate)} au ${end}`;
}

const rounded = (value: number) => formatNumber(Math.round(value * 10) / 10);

/** A cell of the journal's table: no pipe or line break may break the row */
const cell = (text: string) => text.replace(/\|/g, "/").replace(/\s+/g, " ");

const STATUS_LABELS: Record<CriterionResult["status"], string> = {
	met: "OK",
	not_met: "Pas encore",
	insufficient_data: "Données insuffisantes",
	to_confirm: "À confirmer",
	confirmed: "Confirmé",
	note: "Rappel",
};

/** "- [OK] Moyenne de « Indicateur A » sur 7 jours : 3 ou moins — 2,4 (7 valeurs)" */
function criterionLine(result: CriterionResult, indent = ""): string {
	const label = STATUS_LABELS[result.status];
	// A manual criterion's text only repeats its state
	const text = result.text && result.text !== label ? ` — ${result.text}` : "";
	return `${indent}- [${label}] ${result.rule}${text}${referenceNote(result)}`;
}

/** " · référence : 3,2": the value a rolling reference read, so the reader sees what was compared */
function referenceNote(result: CriterionResult): string {
	if (!result.criterion.reference_days || result.reference == null) return "";
	return ` · référence : ${formatNumber(Math.round(result.reference * 10) / 10)}`;
}

/** A watch rule read day by day, against a rolling reference or on episodes: its state is worth showing */
const showsState = (result: CriterionResult) =>
	result.criterion.aggregate === "consecutive_days" ||
	result.criterion.kind === "episode" ||
	Boolean(result.criterion.reference_days);

const TRANSITION_LABELS: Record<TransitionKind, string> = {
	start: "début, étape",
	advance: "passage à l’étape",
	retreat: "retour à l’étape",
	jump: "saut à l’étape",
	finish: "fin du parcours",
};

// Pathways ----------------------------------------------------------------------------------------

function pathwaySections(input: SummaryInput, from: DayKey): string[] {
	const pathways = currentPathways(input.pathways);
	if (pathways.length === 0) return [];
	const data = {
		today: input.today,
		indicators: input.indicators,
		entries: input.entries,
		sessions: sessionFacts(input.sessions),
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
									// A variant counts for its slot's movement (ADR-0013); the slot's tolerance (ADR-0012)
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
		),
	};

	const blocks: string[] = [];
	const changes: string[] = [];
	pathways.forEach((pathway, index) => {
		const overview = overviewOf(pathway, data, {});
		const state = overview.state;
		const stageIndex = pathway.stages.findIndex(
			(stage) => stage.id === state.stageId,
		);
		const stage = stageIndex >= 0 ? pathway.stages[stageIndex] : null;
		let where: string;
		if (state.status === "not_started") where = "non commencé";
		else if (state.status === "finished") {
			where = `terminé le ${shortDay(state.finishedOn ?? input.today)}`;
		} else {
			const position =
				stageIndex >= 0
					? `étape ${stageIndex + 1} sur ${pathway.stages.length}`
					: "étape supprimée";
			const day = stage?.expected_days
				? `jour ${state.daysInStage} sur environ ${stage.expected_days}`
				: `jour ${state.daysInStage}`;
			where = `${position}, « ${state.stageName ?? "?"} » · ${day}`;
		}

		for (const transition of orderedTransitions(
			pathway.transitions,
			input.today,
		)) {
			if (transition.effective_on < from) continue;
			const name =
				pathway.stages.find((item) => item.id === transition.to_stage_id)
					?.name ?? transition.to_stage_name;
			const what =
				transition.kind === "finish"
					? TRANSITION_LABELS.finish
					: `${TRANSITION_LABELS[transition.kind]} « ${name ?? "?"} »`;
			changes.push(
				`- ${weekdayDay(transition.effective_on)} : ${pathway.name} — ${what}`,
			);
		}

		// The main pathway, then the parallel tracks, each with its criteria and watch rules
		const lines = [
			`## ${index === 0 ? "Parcours" : "Piste"} : ${pathway.name}`,
			`Où j’en suis : ${where}`,
		];
		const evaluation = overview.evaluation;
		if (evaluation && evaluation.total > 0) {
			lines.push(
				"",
				`### Critères pour passer à la suite (${stageSummaryText(evaluation.met, evaluation.total)})`,
				...evaluation.advance.map((result) => criterionLine(result)),
			);
			for (const group of evaluation.groups) {
				lines.push(
					`- [${group.status === "met" ? "OK" : "Pas encore"}] ${group.group.label ?? (group.group.min_met === 1 && group.results.length > 1 ? orText(group.results.map((result) => result.rule)) : "Groupe")} : ${group.text}`,
					...group.results.map((result) => criterionLine(result, "  ")),
				);
			}
		}
		if (evaluation && evaluation.watch.length > 0) {
			const triggered = evaluation.watch.filter(isTriggered);
			lines.push("", "### Points de vigilance");
			if (triggered.length === 0) lines.push("Aucun déclenché.");
			else {
				lines.push(
					...triggered.map(
						(result) =>
							`- Déclenché : ${result.criterion.label ?? result.rule}${result.text ? ` — ${result.text}` : ""}${referenceNote(result)}`,
					),
				);
			}
			// Days in a row and rolling references not triggered: where they stand
			lines.push(
				...evaluation.watch
					.filter((result) => !isTriggered(result) && showsState(result))
					.map(
						(result) =>
							`- Pas déclenché : ${result.rule}${result.text ? ` — ${result.text}` : ""}${referenceNote(result)}`,
					),
			);
		}
		blocks.push(lines.join("\n"));
	});

	if (changes.length > 0) {
		blocks.push(["## Changements d’étape", ...changes].join("\n"));
	}
	return blocks;
}

// Regularity --------------------------------------------------------------------------------------

function regularitySection(input: SummaryInput, from: DayKey): string | null {
	const facts = sessionFacts(input.sessions);
	const statuses = dayStatuses(
		from,
		input.today,
		facts,
		input.indicators,
		input.entries,
	);
	const active = activeDayCount(statuses, input.today, input.window);
	const lines: string[] = [];
	if (active > 0) {
		// The streak reads the whole history: it can be longer than the period
		const history = dayStatuses(
			addDays(input.today, -(STREAK_HISTORY_DAYS - 1)),
			input.today,
			facts,
			input.indicators,
			input.entries,
		);
		const current = streak(history, input.today).current;
		lines.push(
			`- Jours actifs : ${active} sur ${input.window}${current >= 2 ? ` · série en cours de ${current} jours` : ""}`,
		);
	}

	// Each program day with a cadence: its adherence when it was expected over the whole period, else
	// only the sessions done (a stage entered or left during the period changes what was expected)
	const links = stageLinks(input.pathways, input.today);
	const current = new Map(
		activeDays(input.programs, links.stageDays, links.states).map((day) => [
			day.id,
			day,
		]),
	);
	for (const day of criteriaDays(input.programs)) {
		if (day.cadence === "free" || day.count === null) continue;
		const cadence =
			day.cadence === "per_day"
				? `${day.count} fois par jour`
				: `${day.count} fois par semaine`;
		const expectedDay = current.get(day.id);
		if (
			expectedDay &&
			(expectedDay.activeSince === null || expectedDay.activeSince <= from)
		) {
			const result = adherence(expectedDay, facts, from, input.today);
			if (result.expected === 0) continue;
			const rate =
				result.rate === null ? "" : ` (${Math.round(result.rate * 100)} %)`;
			lines.push(
				`- ${day.name} (${cadence}) : ${result.done} sur ${result.expected} prévues${rate}`,
			);
			continue;
		}
		const done = facts.filter(
			(fact) =>
				fact.done &&
				fact.programDayId === day.id &&
				fact.day >= from &&
				fact.day <= input.today,
		).length;
		if (done === 0 && !expectedDay) continue;
		lines.push(
			`- ${day.name} (${cadence}) : ${plural(done, "séance faite", "séances faites")}${expectedDay?.activeSince ? ` (prévu depuis le ${shortDay(expectedDay.activeSince)})` : ""}`,
		);
	}
	if (lines.length === 0) return null;
	return ["## Régularité", ...lines].join("\n");
}

// Journal -----------------------------------------------------------------------------------------

/** "4,2 en moyenne", "3 oui sur 7", "B ×3, A ×1" */
function summaryCell(indicator: Indicator, entries: Entry[]): string {
	if (entries.length === 0) return "";
	if (indicator.kind === "yes_no") {
		const yes = entries.filter((entry) => entry.value_number === 1).length;
		return `${yes} oui sur ${entries.length}`;
	}
	if (indicator.kind === "choice") {
		const counts = new Map<string, number>();
		// Each choice ticked counts, several for a multiple choice
		for (const entry of entries) {
			for (const choice of choicesOf(entry)) {
				counts.set(choice, (counts.get(choice) ?? 0) + 1);
			}
		}
		return [...counts]
			.sort((a, b) => b[1] - a[1])
			.map(([choice, count]) => `${choice} ×${count}`)
			.join(", ");
	}
	const values = entries.flatMap((entry) =>
		entry.value_number === null ? [] : [entry.value_number],
	);
	if (values.length === 0) return "";
	const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
	return `moy. ${rounded(mean)}`;
}

function journalSection(input: SummaryInput, from: DayKey): string | null {
	const inWindow = (entry: Entry) =>
		entry.entry_date >= from && entry.entry_date <= input.today;
	const ordered = [...input.indicators].sort(byPosition);
	const withValues = (cadence: Indicator["cadence"]) =>
		ordered.filter(
			(indicator) =>
				indicator.cadence === cadence &&
				input.entries.some(
					(entry) =>
						entry.indicator_id === indicator.id &&
						entry.entry_date >=
							(cadence === "weekly" ? mondayOf(from) : from) &&
						entry.entry_date <= input.today,
				),
		);
	const daily = withValues("daily");
	const weekly = withValues("weekly");
	if (daily.length === 0 && weekly.length === 0) return null;

	const index = indexEntries(input.entries);
	const lines = ["## Journal"];
	if (daily.length > 0) {
		const unitOf = (indicator: Indicator) =>
			indicator.unit
				? ` (${indicator.unit})`
				: indicator.kind === "scale" &&
					  indicator.min_value !== null &&
					  indicator.max_value !== null
					? ` (${formatNumber(indicator.min_value)}-${formatNumber(indicator.max_value)})`
					: "";
		lines.push(
			"Un tiret : rien de noté ce jour-là.",
			"",
			`| Jour | ${daily.map((indicator) => cell(indicator.name + unitOf(indicator))).join(" | ")} |`,
			`|---|${daily.map(() => "---").join("|")}|`,
		);
		for (const day of dayRange(from, input.today)) {
			const values = daily.map((indicator) => {
				const entry = index.get(indicator.id, day);
				if (!entry) return "—";
				// The unit is in the column's title
				return cell(
					displayValue({ kind: indicator.kind, unit: null }, entry) || "—",
				);
			});
			lines.push(`| ${weekdayDay(day)} | ${values.join(" | ")} |`);
		}
		const totals = daily.map((indicator) =>
			cell(
				summaryCell(
					indicator,
					input.entries.filter(
						(entry) => entry.indicator_id === indicator.id && inWindow(entry),
					),
				) || "—",
			),
		);
		lines.push(`| Sur la période | ${totals.join(" | ")} |`);

		// The average of the period against the first values noted, for the notes and numbers
		const starts = daily.flatMap((indicator) => {
			if (indicator.kind !== "scale" && indicator.kind !== "number") return [];
			const comparison = compareToStart(
				seriesOf(input.entries, indicator.id, null),
				input.today,
				input.window,
				7,
			);
			if (comparison.current === null || comparison.start === null) return [];
			const unit = indicator.unit ? ` ${indicator.unit}` : "";
			return [
				`- ${indicator.name} : ${rounded(comparison.current)}${unit} en moyenne sur la période · ${rounded(comparison.start)}${unit} au début (du ${shortDay(comparison.startFrom ?? from)} au ${shortDay(comparison.startTo ?? from)})`,
			];
		});
		if (starts.length > 0) {
			lines.push("", "Par rapport au début :", ...starts);
		}
	}
	for (const indicator of weekly) {
		const values = input.entries
			.filter(
				(entry) =>
					entry.indicator_id === indicator.id &&
					entry.entry_date >= mondayOf(from) &&
					entry.entry_date <= input.today,
			)
			.sort((a, b) => a.entry_date.localeCompare(b.entry_date))
			.map(
				(entry) =>
					`semaine du ${shortDay(entry.entry_date)} : ${displayValue(indicator, entry)}`,
			);
		lines.push(
			"",
			`${indicator.name} (chaque semaine) : ${values.join(" · ")}`,
		);
	}
	return lines.join("\n");
}

// Sessions ----------------------------------------------------------------------------------------

type LoggedSet =
	SummarySession["logged_exercises"][number]["logged_sets"][number];

/** "20 kg × 10", "PDC × 12", "30 s", "5 kg · 30 s", "12" */
function setText(
	set: LoggedSet,
	movement: SummarySession["logged_exercises"][number]["movement"],
): string {
	const timed =
		set.duration_seconds !== null || movement?.measure === "duration";
	const load = loadLabel(set.weight, movement?.load_type ?? "external");
	// A load of 0 on a movement with an external load reads as nothing: the set had no added load
	const shownLoad = load && !(set.weight === 0 && load !== "PDC") ? load : null;
	if (timed) {
		const seconds = `${set.duration_seconds ?? set.reps} s`;
		return shownLoad && shownLoad !== "PDC"
			? `${shownLoad} · ${seconds}`
			: seconds;
	}
	return shownLoad ? `${shownLoad} × ${set.reps}` : `${set.reps} reps`;
}

/** Identical sets in a row counted once: "3 × (20 kg × 10), 22,5 kg × 8" */
function setsText(texts: string[]): string {
	const runs: { text: string; count: number }[] = [];
	for (const text of texts) {
		const last = runs[runs.length - 1];
		if (last && last.text === text) last.count += 1;
		else runs.push({ text, count: 1 });
	}
	return runs
		.map((run) =>
			run.count === 1
				? run.text
				: / [×·] /.test(run.text)
					? `${run.count} × (${run.text})`
					: `${run.count} × ${run.text}`,
		)
		.join(", ");
}

function exerciseLine(
	exercise: SummarySession["logged_exercises"][number],
	loadTypes: Map<string, string>,
): string | null {
	// The user's own load type for a library movement wins over the library's
	const movement = exercise.movement && {
		...exercise.movement,
		load_type:
			(exercise.movement.id && loadTypes.get(exercise.movement.id)) ||
			exercise.movement.load_type,
	};
	const sets = [...exercise.logged_sets].sort(
		(a, b) => a.set_order - b.set_order,
	);
	const working = sets.filter((set) => set.kind !== "warmup");
	const warmups = sets.length - working.length;
	// Done as a variant of the slot's movement (ADR-0013): which one, said once
	const slotMovement = exercise.slot?.movement?.name;
	const variant =
		slotMovement && exercise.movement && slotMovement !== exercise.movement.name
			? ` (variante de ${slotMovement})`
			: "";
	const name = `${exercise.movement?.name ?? "Exercice supprimé"}${variant}`;
	const parts: string[] = [];
	const texts = (side: "left" | "right" | null) =>
		working
			.filter((set) => set.side === side)
			.map((set) => setText(set, movement));
	const left = texts("left");
	const right = texts("right");
	const both = texts(null);
	if (both.length > 0) parts.push(setsText(both));
	// « par côté » only when both sides hold the same sets
	if (left.length > 0 && left.join() === right.join()) {
		parts.push(`${setsText(left)} (par côté)`);
	} else {
		if (left.length > 0) parts.push(`gauche ${setsText(left)}`);
		if (right.length > 0) parts.push(`droite ${setsText(right)}`);
	}
	const warmup =
		warmups > 0 ? ` + ${plural(warmups, "série")} d’échauffement` : "";
	if (parts.length === 0 && !warmup && !exercise.comment) return null;
	const comment = exercise.comment ? ` — « ${cell(exercise.comment)} »` : "";
	if (parts.length === 0) {
		const only =
			warmups > 0
				? `${plural(warmups, "série")} d’échauffement`
				: "aucune série";
		return `- ${name} : ${only}${comment}`;
	}
	return `- ${name} : ${parts.join(" · ")}${warmup}${comment}`;
}

function sessionsSection(input: SummaryInput, from: DayKey): string | null {
	const facts = new Map(
		sessionFacts(input.sessions).map((fact) => [fact.id, fact]),
	);
	const done = input.sessions
		.filter((session) => {
			const fact = facts.get(session.id);
			return (
				session.is_done &&
				fact !== undefined &&
				fact.day >= from &&
				fact.day <= input.today
			);
		})
		.sort((a, b) => a.date_session.localeCompare(b.date_session));
	if (done.length === 0) return null;
	const loadTypes = new Map(
		(input.movementSettings ?? []).flatMap((setting) =>
			setting.load_type
				? [[setting.movement_id, setting.load_type] as const]
				: [],
		),
	);

	const blocks = [`## Séances faites (${done.length})`];
	for (const session of done) {
		const day = facts.get(session.id)?.day ?? input.today;
		const name = session.program_day?.name ?? session.label ?? "Séance libre";
		const program = session.program_day?.program?.name;
		const lines = [
			`### ${weekdayDay(day)} — ${name}${program ? ` (${program})` : ""}`,
		];
		if (session.place?.name) lines.push(`Lieu : ${session.place.name}`);
		if (session.body_weight) {
			lines.push(`Poids du corps : ${formatNumber(session.body_weight)} kg`);
		}
		if (session.comment) lines.push(`Note : « ${cell(session.comment)} »`);
		const exercises = [...session.logged_exercises]
			.sort((a, b) => a.created_at.localeCompare(b.created_at))
			.flatMap((exercise) => {
				const line = exerciseLine(exercise, loadTypes);
				return line ? [line] : [];
			});
		lines.push(...exercises);
		blocks.push(lines.join("\n"));
	}
	return blocks.join("\n\n");
}

// The whole text ----------------------------------------------------------------------------------

/** The Markdown copied for Claude; only the title when there is nothing in the period */
export function weeklySummary(input: SummaryInput): string {
	const from = addDays(input.today, -(input.window - 1));
	const header = [
		`# Bilan Hero App — ${periodText(from, input.today)}`,
		`Les ${input.window} derniers jours. Données notées dans l’application ; les règles des parcours sont celles que j’ai écrites.`,
	].join("\n");
	const sections = [
		...pathwaySections(input, from),
		regularitySection(input, from),
		journalSection(input, from),
		sessionsSection(input, from),
	].filter((section): section is string => section !== null);
	if (sections.length === 0) {
		return `${header}\n\nRien de noté sur la période.\n`;
	}
	return `${[header, ...sections].join("\n\n")}\n`;
}
