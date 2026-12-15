// The complete export of a user's data as one JSON object, written to be handed as is to a person or
// a language model: readable keys, names instead of internal ids, and a `description` first that
// explains the structure. Its indicators, movements, programs and pathways use the keys of the import
// file (docs/IMPORT.md): an export reads back into an account. Built from the rows read by
// lib/queries/export.ts. Pure, unit-tested with `npm test`.
import { EXPORT_FORMAT, FORMAT_VERSION } from "../pathway/import.ts";
import {
	exportMovements,
	exportPathways,
	type MovementForExport,
	type PathwayForExport,
} from "../pathway/transfer.ts";
import {
	exportPlans,
	planNames,
	type GoalForExport,
	type PlanForExport,
} from "../plan/transfer.ts";
import { readTolerance } from "../session/tolerance.ts";
import { dayKeyOf } from "./dates.ts";
import { byPosition, indicatorHelp, type Indicator } from "./indicators.ts";
import { exportValue, type Entry } from "./values.ts";

type Named = { name: string } | null;

/** A row of movement_settings with its movement's name */
export type MovementSettingForExport = {
	unilateral: boolean | null;
	increment_kg: number | null;
	load_type: "external" | "bodyweight_plus" | "assisted" | "none" | null;
	movement: Named;
};

export type ExportProgram = {
	id: string;
	name: string;
	archived_at: string | null;
	/** Its plan (ADR-0011); missing: in no plan */
	plan_id?: string | null;
	program_days: {
		id: string;
		name: string;
		position: number;
		cadence: "free" | "per_day" | "per_week";
		cadence_count: number | null;
		min_gap_hours: number | null;
		/** Absent in older callers: guided */
		execution_mode?: "guided" | "quick";
		slots: {
			position: number;
			is_key_lift: boolean;
			superset_group: number | null;
			progression_rule: string;
			/** Missing in a row read before the column existed */
			progression_step?: number | null;
			rest_seconds: number | null;
			rest_per_side: boolean;
			tempo: string | null;
			note: string | null;
			cues?: unknown;
			effort_cap?: number | null;
			tolerance?: unknown;
			finisher_kind: string | null;
			finisher_count: number | null;
			finisher_load_step: number | null;
			finisher_rest_seconds: number | null;
			movement: Named;
			finisher_movement: Named;
			alternatives: {
				position: number;
				reason: string | null;
				movement: Named;
				/** A variant's own dose (ADR-0013); missing in a row read before the columns existed */
				label?: string | null;
				set_count?: number | null;
				rep_min?: number | null;
				rep_max?: number | null;
				hold_seconds?: number | null;
				load_kg?: number | null;
			}[];
			set_prescriptions: {
				position: number;
				rep_min: number | null;
				rep_max: number | null;
				load_rule: string;
				load_value: number | null;
				rest_seconds: number | null;
				label: string | null;
				hold_seconds?: number | null;
				distance_m?: number | null;
			}[];
		}[];
	}[];
};

export type ExportSession = {
	date_session: string;
	started_at: string | null;
	ended_at: string | null;
	label: string | null;
	body_weight: number | null;
	comment: string | null;
	is_done: boolean;
	program_day: { name: string; program: Named } | null;
	/** Where it was done (ADR-0013); missing in older callers */
	place?: Named;
	logged_exercises: {
		created_at: string;
		/** The slot it was done for, with that slot's movement (ADR-0013); missing in older callers */
		slot?: { movement: Named } | null;
		comment: string | null;
		effort?: number | null;
		feel?: unknown;
		movement: Named;
		logged_sets: {
			set_order: number;
			kind: string;
			side: string | null;
			weight: number;
			reps: number;
			duration_seconds: number | null;
			hold_seconds?: number | null;
			distance_m?: number | null;
			effort?: number | null;
			completed_at: string | null;
			target_weight: number | null;
			target_rep_min: number | null;
			target_rep_max: number | null;
			target_reason: string | null;
		}[];
	}[];
};

export type ExportInput = {
	/** When the export is made */
	exportedAt: Date;
	/** With their plan (ADR-0011) */
	indicators: (Indicator & { plan_id?: string | null })[];
	entries: Entry[];
	programs: ExportProgram[];
	activeProgramId: string | null;
	sessions: ExportSession[];
	/** The user's own movements (not the library) */
	movements: MovementForExport[];
	/** The user's settings of library movements */
	movementSettings?: MovementSettingForExport[];
	pathways: PathwayForExport[];
	/** Places and their equipment (ADR-0013); missing: none */
	places?: PlaceForExport[];
	/** Plans and goals (ADR-0011); missing: none */
	plans?: PlanForExport[];
	goals?: GoalForExport[];
	activePlanId?: string | null;
};

const DESCRIPTION = [
	"Export complet des données d’un utilisateur de Hero App (carnet de musculation et journal quotidien).",
	"Les clés absentes n’ont pas de valeur. Les dates sont des jours civils locaux (AAAA-MM-JJ) ; les charges sont en kilos, les repos et durées en secondes.",
	"`plans` : ce que l’utilisateur suit, chacun avec ses objectifs (`goals`) ; `active` : le plan suivi. Un indicateur, un programme ou un parcours dit son plan dans `plan` ; sans `plan`, il apparaît avec tous les plans. Un objectif a un `horizon` (short : court terme, medium : moyen terme, long : long terme), une `target_date` facultative (affichée, jamais lue pour décider), `achieved_at` quand l’utilisateur l’a dit atteint, et une `target` : absente, il le confirme lui-même ; indicator, sessions (mêmes clés qu’un critère de parcours, sur les `window_days` derniers jours) ou stage (une étape `stage` du parcours `pathway` atteinte). L’application montre où en est un objectif, elle ne le coche jamais.",
	"`indicators` : ce que l’utilisateur note dans son journal. `type` vaut scale (note entière de `min` à `max`), number (nombre libre, avec `unit`), yes_no (true / false) ou choice (une valeur parmi `choices` ; avec `multiple`, une liste de plusieurs d’entre elles). `cadence` vaut daily, weekly ou periodic ; un indicateur weekly est noté une fois par semaine, à la date du lundi ; un indicateur periodic (un bilan) est noté tous les `interval_days` jours, sans jamais être en retard. `lower_is_better` dit dans quel sens une évolution est une amélioration ; absent, aucun sens n’est meilleur. `archived` : l’indicateur n’est plus saisi, son historique reste. `pinned` : l’indicateur est épinglé, en tête de l’écran Progression. `ask_after` (`program`, `day`) : demandé seulement les jours où une séance de ce jour de programme a été faite ; `ask_on_session_day` : demandé seulement les jours où une séance a eu lieu ; `ask_if` : demandé seulement les jours où cet indicateur oui / non vaut oui ; ailleurs il n’est ni demandé ni manquant. `ask_from` / `ask_until` : demandé seulement entre ces deux jours, inclus ; hors de cette période il n’est ni demandé ni manquant, ses valeurs restent. `help` : l’aide que l’utilisateur a écrite pour expliquer le nom, avec ses mots.",
	"`journal` : un élément par jour ayant au moins une valeur, du plus ancien au plus récent ; `values` associe le nom de chaque indicateur à sa valeur ce jour-là. Un jour ou un indicateur absent signifie « non renseigné », pas zéro.",
	"`format` et `version` identifient le fichier : il se réimporte dans l’application (Réglages, Importer un parcours), qui en reprend tout ce qui n’est pas déjà dans le compte : indicateurs, journal, mouvements et leurs réglages, programmes, parcours et leur historique, séances avec leurs séries.",
	"`movements` : les mouvements créés par l’utilisateur (la bibliothèque partagée n’y est pas). `measure` vaut reps (répétitions) ou duration (secondes) ; `load_type` external (charge ajoutée), bodyweight_plus (poids du corps plus une charge), assisted (poids du corps avec assistance) ou none (sans charge) ; `unilateral` : fait un côté à la fois ; `increment_kg` : le pas de charge. `movement_settings` : les réglages que l’utilisateur a donnés à des mouvements de la bibliothèque (`movement`, son nom), mêmes clés.",
	"`programs` : les programmes d’entraînement. `days` → `cadence` (absente : jour sans fréquence attendue ; `kind` per_day ou per_week, `count` séances attendues par jour ou par semaine du lundi au dimanche, `min_gap_hours` délai minimal entre deux séances du jour) et `slots` (un exercice du jour, avec `alternatives`) → `sets` (ce que chaque série demande : fourchette `rep_min`-`rep_max`, en secondes pour un exercice chronométré ; `load_rule` same / percent / step et `load_value` donnent la charge par rapport à la série précédente). `progression_rule` : per_set (chaque série monte seule), all_sets (toutes ensemble), manual, volume_then_load (les répétitions montent jusqu’au haut de la fourchette, puis la charge) ou duration (la durée tenue monte de `progression_step` secondes). `superset_group` : les slots d’un même groupe s’enchaînent en superset. `mode` quick : le jour se fait en « Routine express » (une liste à cocher) ; absent, en séance guidée. `cues` : les consignes du slot (`setup` position de départ, `execution`, `feel` à sentir, `errors` erreurs à éviter, `stop_rule` critère d’arrêt, `progression_note`) ; `effort_cap` : le plafond d’effort sur 10 écrit par l’utilisateur ; `tolerance` : la tolérance d’effort écrite par l’utilisateur (`pain_max` douleur locale sur 10 au plus, `recovery_minutes` minutes pour revenir au calme, `next_day` pas plus forte le lendemain, `consequence` ce que l’utilisateur a écrit pour le cas où elle est dépassée). Dans `sets`, `hold_seconds` est la tenue de chaque répétition et `distance_m` une distance en mètres. Une alternative peut avoir sa propre dose (`label`, `sets` séries, `rep_min`-`rep_max`, `hold_seconds`, `load_kg`, un niveau pour un élastique) ; une clé absente reprend celle du slot.",
	"`places` : les lieux où l’utilisateur s’entraîne, avec leur matériel (`equipment`, les clés du matériel de la bibliothèque : barbell, dumbbell, bands…), `band_levels` (niveaux d’élastiques), `dumbbell_min_kg` et `dumbbell_step_kg` (plus petit haltère et pas entre deux). Au début d’une séance, l’application prend pour chaque slot le premier mouvement, le sien puis ses alternatives, que le matériel du lieu permet.",
	"`pathways` : les parcours en étapes que l’utilisateur a écrits ou importés, du principal aux pistes. `baseline` : la période de référence (`from`, `to`). `stages` : les étapes dans l’ordre, avec `expected_days` (durée indicative, jamais lue pour décider), `note`, `days` (les jours de programme à faire pendant l’étape, par `program` et `day`), `criteria` (pour passer à la suite) et `watch` (points de vigilance de l’étape) ; `watch` au niveau du parcours vaut pour toutes ses étapes. Un critère a un `kind` : indicator (`indicator` lu sur les `window_days` derniers jours avec `aggregate` average, sum, min, max ou matching_days, comparé par `comparator` lte (≤) ou gte (≥) à `threshold` ; `reference` baseline compare la moyenne à celle de la période de référence, en écart dans l’unité de l’indicateur ou, avec `reference_mode` percent, en pourcentage de la moyenne de référence ; matching_days compte les jours qui satisfont le seuil, entre `count_min` et `count_max` ; consecutive_days demande que le seuil tienne `count_min` jours de suite, l’état durant jusqu’à ce que la condition de fin (`end_comparator`, `end_threshold`) tienne `end_count` jours de suite, ou sans elle jusqu’au premier jour où le seuil ne tient plus ; avec `reference_days`, la référence est la moyenne, ou avec `reference_stat` median la médiane, des `reference_days` jours précédents au lieu de la période de référence, sans les jours où l’indicateur oui / non `exclude_indicator` vaut oui, lus `reference_offset_days` jours plus tôt quand il est donné, et plafonnée par `reference_cap` (`baseline_plus` : la plus basse de cette référence et de la moyenne de la période de référence plus cette marge) ; `min_entries` valeurs au moins pour conclure), episode (des jours d’épisode : un jour où l’un des points de vigilance du parcours nommés par leur `label` dans `rules` s’est déclenché, ou où l’indicateur oui / non `indicator` vaut oui ; `aggregate` matching_days compte ces jours entre `count_min` et `count_max`, consecutive_days demande un épisode en cours d’au moins `count_min` jours de suite, starts au moins `count_min` épisodes commencés, sur les `window_days` derniers jours ; `min_entries` jours renseignés au moins pour conclure), sessions (`measure` sessions, active_days ou adherence en pourcentage, pour un jour `day` ou ceux de l’étape, `count_min` ou `threshold`, sur `window_days` jours ou depuis le début de l’étape), min_days (`count_min` jours dans l’étape au moins), performance (une même séance compte `sets` séries de `movement` qui atteignent la cible : `measure` reps avec `reps`, duration avec `seconds` ou weight avec `weight`, en kilos ; `weight` avec reps ou duration : seules les séries à cette charge ou plus comptent ; sur `window_days` jours ou depuis le début de l’étape ; `within_tolerance` : seules comptent les séances dont le ressenti reste dans la tolérance du slot) ou manual (une phrase `label` que l’utilisateur confirme lui-même, `confirmed_on`). Un élément `kind` group demande au moins `min_met` de ses `criteria` (avec 1, « A ou B »). Un point de vigilance a une `action` : alert (alerte) ou retreat (proposer de revenir à l’étape précédente), et son message dans `label`. `history` : les passages confirmés, dans l’ordre, avec `kind` start, advance, retreat, jump ou finish, l’étape atteinte (`stage`, avec `stage_deleted` quand cette étape a été supprimée depuis) et le jour (`effective_on`). `reminders` : les rappels datés du parcours, chacun dû `after_days` jours après son début (le premier passage), avec `label`, `note` et `done_on` le jour où l’utilisateur l’a dit fait. L’application applique ces règles telles qu’elles sont écrites et ne donne aucun avis.",
	"`sessions` : les séances, de la plus ancienne à la plus récente : `date` (le jour local), `date_time` (l’heure exacte, en UTC), `started_at` et `ended_at` (le début et la fin d’une séance guidée), `done` (séance terminée), le jour de programme (`program`, `program_day`), `body_weight_kg`, `place` (le lieu), puis `exercises` et leurs `sets` ; `variant_of` : l’exercice a été fait comme variante de ce mouvement du programme. `type` vaut warmup, working, drop, cheat, switch ou mini ; `side` left / right pour un exercice fait un côté à la fois ; `load_kg`, puis `reps` ou `duration_seconds` ; `completed_at` : quand la série a été faite ; `hold_seconds` (tenue de chaque répétition), `distance_m` et `effort` (sur 10) quand ils ont été notés ; `target` est ce que l’application proposait pour la série (`reason` dit pourquoi). Un exercice peut avoir un `effort` (sur 10) et un `feel` (le ressenti : `level` ok, discomfort ou pain, `pain` sur 10, `note`, et pour la tolérance du slot `recovered` revenue au calme à temps, `worse_next_day` plus forte le lendemain). Les trophées n’y sont pas : l’application les recalcule à partir des séries.",
].join("\n");

// Drops the keys that hold nothing, so the file stays short and a missing key always means "no value"
function compact<T extends Record<string, unknown>>(row: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(row).filter(
			([, value]) =>
				value !== null &&
				value !== undefined &&
				value !== "" &&
				!(Array.isArray(value) && value.length === 0),
		),
	) as Partial<T>;
}

/**
 * The name each indicator is exported under. Names are unique per user in the database; should two
 * ever collide, the later ones get a number so no value is lost.
 */
export function exportNames(
	indicators: Pick<Indicator, "id" | "name" | "position">[],
): Map<string, string> {
	const names = new Map<string, string>();
	const used = new Set<string>();
	for (const indicator of [...indicators].sort(byPosition)) {
		let name = indicator.name.trim();
		for (let n = 2; used.has(name.toLowerCase()); n += 1) {
			name = `${indicator.name.trim()} (${n})`;
		}
		used.add(name.toLowerCase());
		names.set(indicator.id, name);
	}
	return names;
}

/** The journal by day, oldest first: each day's values under the indicators' names */
export function journalByDay(indicators: Indicator[], entries: Entry[]) {
	const names = exportNames(indicators);
	const byId = new Map(
		indicators.map((indicator) => [indicator.id, indicator]),
	);
	const order = new Map(
		[...indicators].sort(byPosition).map((indicator, i) => [indicator.id, i]),
	);
	const days = new Map<string, Entry[]>();
	for (const entry of entries) {
		if (!byId.has(entry.indicator_id)) continue;
		const day = days.get(entry.entry_date) ?? [];
		day.push(entry);
		days.set(entry.entry_date, day);
	}
	return [...days.keys()].sort().map((date) => ({
		date,
		values: Object.fromEntries(
			(days.get(date) as Entry[])
				.sort(
					(a, b) =>
						(order.get(a.indicator_id) ?? 0) - (order.get(b.indicator_id) ?? 0),
				)
				.map((entry) => [
					names.get(entry.indicator_id) as string,
					exportValue(byId.get(entry.indicator_id) as Indicator, entry),
				]),
		),
	}));
}

function exportIndicators(
	indicators: (Indicator & { plan_id?: string | null })[],
	plan: (planId: string | null | undefined) => string | null,
	days: Map<string, { program: string; day: string }>,
) {
	const names = exportNames(indicators);
	return [...indicators].sort(byPosition).map((indicator) =>
		compact({
			name: names.get(indicator.id),
			plan: plan(indicator.plan_id),
			type: indicator.kind,
			min: indicator.min_value,
			max: indicator.max_value,
			unit: indicator.unit,
			choices: indicator.choices,
			group: indicator.group_name,
			cadence: indicator.cadence,
			interval_days:
				indicator.cadence === "periodic"
					? (indicator.interval_days ?? null)
					: null,
			lower_is_better: indicator.lower_is_better,
			archived: indicator.archived_at !== null ? true : null,
			pinned: indicator.pinned ? true : null,
			multiple: indicator.kind === "choice" && indicator.multiple ? true : null,
			ask_after: indicator.ask_after_program_day_id
				? (days.get(indicator.ask_after_program_day_id) ?? null)
				: null,
			ask_if: indicator.ask_if_indicator_id
				? (names.get(indicator.ask_if_indicator_id) ?? null)
				: null,
			ask_on_session_day: indicator.ask_on_session_day ? true : null,
			ask_from: indicator.ask_from ?? null,
			ask_until: indicator.ask_until ?? null,
			help: indicatorHelp(indicator),
		}),
	);
}

const inOrder = <T extends { position: number }>(rows: T[]) =>
	[...rows].sort((a, b) => a.position - b.position);

function exportPrograms(
	programs: ExportProgram[],
	activeProgramId: string | null,
	plan: (planId: string | null | undefined) => string | null,
) {
	return programs.map((program) =>
		compact({
			name: program.name,
			plan: plan(program.plan_id),
			active: program.id === activeProgramId ? true : null,
			archived: program.archived_at !== null ? true : null,
			days: inOrder(program.program_days).map((day) => ({
				name: day.name,
				// Only a day with an expected frequency or a delay has a cadence
				...(day.cadence !== "free" || day.min_gap_hours !== null
					? {
							cadence: compact({
								kind: day.cadence,
								count: day.cadence_count,
								min_gap_hours: day.min_gap_hours,
							}),
						}
					: {}),
				// Only a « Routine express » says its mode: guided is the default
				...(day.execution_mode === "quick" ? { mode: "quick" } : {}),
				slots: inOrder(day.slots).map((slot) =>
					compact({
						movement: slot.movement?.name,
						key_lift: slot.is_key_lift ? true : null,
						superset_group: slot.superset_group,
						progression_rule: slot.progression_rule,
						progression_step:
							slot.progression_rule === "duration"
								? (slot.progression_step ?? null)
								: null,
						rest_seconds: slot.rest_seconds,
						rest_per_side: slot.rest_per_side ? true : null,
						tempo: slot.tempo,
						note: slot.note,
						cues: slot.cues ?? null,
						effort_cap: slot.effort_cap,
						tolerance: readTolerance(slot.tolerance),
						finisher: slot.finisher_kind
							? compact({
									type: slot.finisher_kind,
									count: slot.finisher_count,
									load_step_kg: slot.finisher_load_step,
									rest_seconds: slot.finisher_rest_seconds,
									movement: slot.finisher_movement?.name,
								})
							: null,
						alternatives: inOrder(slot.alternatives).map((alternative) =>
							compact({
								movement: alternative.movement?.name,
								reason: alternative.reason,
								label: alternative.label,
								sets: alternative.set_count,
								rep_min: alternative.rep_min,
								rep_max: alternative.rep_max,
								hold_seconds: alternative.hold_seconds,
								load_kg: alternative.load_kg,
							}),
						),
						sets: inOrder(slot.set_prescriptions).map((set) =>
							compact({
								rep_min: set.rep_min,
								rep_max: set.rep_max,
								// 'none': the set has no load relative to the previous one
								load_rule: set.load_rule === "none" ? null : set.load_rule,
								load_value: set.load_value,
								rest_seconds: set.rest_seconds,
								label: set.label,
								hold_seconds: set.hold_seconds,
								distance_m: set.distance_m,
							}),
						),
					}),
				),
			})),
		}),
	);
}

/** A place as the export reads it (a `places` row fits) */
export type PlaceForExport = {
	name: string;
	position: number;
	equipment: string[];
	band_levels: number | null;
	dumbbell_min_kg: number | null;
	dumbbell_step_kg: number | null;
};

/** The places and their equipment, in their order (ADR-0013) */
export function exportPlaces(places: PlaceForExport[]) {
	return [...places]
		.sort((a, b) => a.position - b.position)
		.map((place) =>
			compact({
				name: place.name,
				equipment: place.equipment,
				band_levels: place.band_levels,
				dumbbell_min_kg: place.dumbbell_min_kg,
				dumbbell_step_kg: place.dumbbell_step_kg,
			}),
		);
}

/** The user's settings of library movements, by the movement's name */
export function exportMovementSettings(settings: MovementSettingForExport[]) {
	return settings
		.filter((setting) => setting.movement)
		.map((setting) =>
			compact({
				movement: setting.movement?.name,
				unilateral: setting.unilateral,
				increment_kg: setting.increment_kg,
				load_type: setting.load_type,
			}),
		)
		.filter((setting) => Object.keys(setting).length > 1)
		.sort((a, b) => (a.movement ?? "").localeCompare(b.movement ?? ""));
}

function exportSessions(sessions: ExportSession[]) {
	return [...sessions]
		.sort((a, b) => a.date_session.localeCompare(b.date_session))
		.map((session) =>
			compact({
				// The local day the session was done on
				date: dayKeyOf(new Date(session.date_session)),
				// Its exact time: what the import matches a session of the account by
				date_time: new Date(session.date_session).toISOString(),
				started_at: session.started_at
					? new Date(session.started_at).toISOString()
					: null,
				ended_at: session.ended_at
					? new Date(session.ended_at).toISOString()
					: null,
				label: session.label,
				program: session.program_day?.program?.name,
				program_day: session.program_day?.name,
				body_weight_kg: session.body_weight || null,
				place: session.place?.name,
				comment: session.comment,
				done: session.is_done,
				exercises: [...session.logged_exercises]
					.sort((a, b) => a.created_at.localeCompare(b.created_at))
					.map((exercise) =>
						compact({
							movement: exercise.movement?.name,
							// Done as a variant of its slot's movement (ADR-0013)
							variant_of:
								exercise.slot?.movement?.name &&
								exercise.slot.movement.name !== exercise.movement?.name
									? exercise.slot.movement.name
									: null,
							comment: exercise.comment,
							effort: exercise.effort,
							feel: exercise.feel ?? null,
							sets: [...exercise.logged_sets]
								.sort((a, b) => a.set_order - b.set_order)
								.map((set) => {
									const timed = set.duration_seconds !== null;
									const hasTarget =
										set.target_weight !== null ||
										set.target_rep_min !== null ||
										set.target_rep_max !== null;
									return compact({
										type: set.kind,
										side: set.side,
										load_kg: set.weight,
										reps: timed ? null : set.reps,
										duration_seconds: set.duration_seconds,
										hold_seconds: set.hold_seconds,
										distance_m: set.distance_m,
										effort: set.effort,
										completed_at: set.completed_at
											? new Date(set.completed_at).toISOString()
											: null,
										target: hasTarget
											? compact({
													load_kg: set.target_weight,
													rep_min: set.target_rep_min,
													rep_max: set.target_rep_max,
													reason: set.target_reason,
												})
											: null,
									});
								}),
						}),
					),
			}),
		);
}

/** The whole export, `description` first */
export function buildExport(input: ExportInput) {
	const days = new Map(
		input.programs.flatMap((program) =>
			program.program_days.map(
				(day) => [day.id, { program: program.name, day: day.name }] as const,
			),
		),
	);
	const plans = input.plans ?? [];
	const plan = planNames(plans);
	const indicators = exportNames(input.indicators);
	return {
		description: DESCRIPTION,
		format: EXPORT_FORMAT,
		version: FORMAT_VERSION,
		exported_at: input.exportedAt.toISOString(),
		plans: exportPlans(plans, input.goals ?? [], input.activePlanId ?? null, {
			indicators,
			days,
			pathways: input.pathways,
		}),
		places: exportPlaces(input.places ?? []),
		indicators: exportIndicators(input.indicators, plan, days),
		journal: journalByDay(input.indicators, input.entries),
		movements: exportMovements(input.movements),
		movement_settings: exportMovementSettings(input.movementSettings ?? []),
		programs: exportPrograms(input.programs, input.activeProgramId, plan),
		pathways: exportPathways(input.pathways, { indicators, days, plan }),
		sessions: exportSessions(input.sessions),
	};
}

/** "hero-app-donnees-2026-12-05.json" or "hero-app-journal-2026-12-05.csv" */
export function exportFileName(day: string, kind: "donnees" | "journal") {
	return `hero-app-${kind}-${day}.${kind === "journal" ? "csv" : "json"}`;
}
