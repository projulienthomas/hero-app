// Everything the export reads, from a client passed in (the app's, or a script's against a local
// database). Each list is read page by page until an empty page (the API returns at most 1000 rows
// per request); embedded rows (a program's days, a session's sets) are not limited.
import type {
	ExportProgram,
	ExportSession,
	MovementSettingForExport,
} from "../journal/export.ts";
import type { MovementForExport } from "../pathway/transfer.ts";
import type { SummarySession } from "../export/weekly-summary.ts";

import { fetchPathways } from "./pathway-rows.ts";
import { fetchAllPages, unwrapMaybe, type Client } from "./results.ts";
import type {
	GoalRow,
	PlaceRow,
	IndicatorEntry,
	IndicatorRow,
	PathwayDetail,
	PlanRow,
} from "./types";

// Names instead of ids: the export is read by a person or a language model. Day ids only link the
// pathways to their days; they are not written.
const PROGRAMS_SELECT =
	"id, name, archived_at, plan_id, program_days(id, name, position, cadence, cadence_count, min_gap_hours, execution_mode, slots(position, is_key_lift, superset_group, progression_rule, progression_step, rest_seconds, rest_per_side, tempo, note, cues, effort_cap, tolerance, finisher_kind, finisher_count, finisher_load_step, finisher_rest_seconds, movement:movements!slots_movement_id_fkey(name), finisher_movement:movements!slots_finisher_movement_id_fkey(name), alternatives:slot_alternatives(position, reason, label, set_count, rep_min, rep_max, hold_seconds, load_kg, movement:movements(name)), set_prescriptions(position, rep_min, rep_max, load_rule, load_value, rest_seconds, label, hold_seconds, distance_m)))";

const SESSIONS_SELECT =
	"id, program_day_id, date_session, started_at, ended_at, label, body_weight, comment, is_done, program_day:program_days(name, program:programs(name)), place:places(name), logged_exercises(created_at, comment, effort, feel, movement:movements(id, name, measure, load_type), slot:slots(movement_id, tolerance, movement:movements!slots_movement_id_fkey(id, name)), logged_sets(set_order, kind, side, weight, reps, duration_seconds, hold_seconds, distance_m, effort, completed_at, target_weight, target_rep_min, target_rep_max, target_reason))";

// Sessions carry their exercises and sets: smaller pages keep each answer light
const SESSIONS_PAGE_SIZE = 100;

export type ExportRows = {
	indicators: IndicatorRow[];
	entries: IndicatorEntry[];
	programs: ExportProgram[];
	activeProgramId: string | null;
	/** With their id and program day, for « Copier pour Claude » (the export file leaves them out) */
	sessions: (ExportSession & SummarySession)[];
	movements: MovementForExport[];
	movementSettings: (MovementSettingForExport & { movement_id: string })[];
	pathways: PathwayDetail[];
	plans: PlanRow[];
	goals: GoalRow[];
	activePlanId: string | null;
	/** Places and their equipment (ADR-0013) */
	places: PlaceRow[];
};

export type ExportScope = "all" | "journal";

const exportPage = { untilEmpty: true } as const;

/** The journal: indicators and every value entered */
export async function fetchJournalRows(client: Client) {
	const [indicators, entries] = await Promise.all([
		fetchAllPages<IndicatorRow>(
			(from, to) =>
				client
					.from("indicators")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchAllPages<IndicatorEntry>(
			(from, to) =>
				client
					.from("indicator_entries")
					.select(
						"indicator_id, entry_date, value_number, value_text, value_choices",
					)
					.order("entry_date", { ascending: true })
					.order("indicator_id", { ascending: true })
					.range(from, to),
			exportPage,
		),
	]);
	return { indicators, entries };
}

/** Everything the export holds; the CSV only needs the journal, the rest is then left out */
export async function fetchExportRows(
	client: Client,
	scope: ExportScope,
): Promise<ExportRows> {
	const journal = fetchJournalRows(client);
	if (scope === "journal") {
		return {
			...(await journal),
			programs: [],
			sessions: [],
			movements: [],
			movementSettings: [],
			pathways: [],
			activeProgramId: null,
			plans: [],
			goals: [],
			activePlanId: null,
			places: [],
		};
	}
	const [
		rows,
		programs,
		sessions,
		movements,
		movementSettings,
		pathways,
		profile,
		plans,
		goals,
		places,
	] = await Promise.all([
		journal,
		fetchAllPages<ExportProgram>(
			(from, to) =>
				client
					.from("programs")
					.select(PROGRAMS_SELECT)
					.order("created_at", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchAllPages<ExportSession & SummarySession>(
			(from, to) =>
				client
					.from("sessions")
					.select(SESSIONS_SELECT)
					.order("date_session", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			{ ...exportPage, pageSize: SESSIONS_PAGE_SIZE },
		),
		// The user's own movements: the library is shared and not theirs to export
		fetchAllPages<MovementForExport>(
			(from, to) =>
				client
					.from("movements")
					.select("name, measure, load_type, unilateral, increment_kg, notes")
					.not("owner_id", "is", null)
					.order("name", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		// The user's settings of library movements
		fetchAllPages<MovementSettingForExport & { movement_id: string }>(
			(from, to) =>
				client
					.from("movement_settings")
					.select(
						"movement_id, unilateral, increment_kg, load_type, movement:movements(name)",
					)
					.order("movement_id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchPathways(client),
		client
			.from("profiles")
			.select("active_program_id, active_plan_id")
			.maybeSingle(),
		fetchAllPages<PlanRow>(
			(from, to) =>
				client
					.from("plans")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchAllPages<GoalRow>(
			(from, to) =>
				client
					.from("goals")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchAllPages<PlaceRow>(
			(from, to) =>
				client
					.from("places")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
	]);
	return {
		...rows,
		programs,
		sessions,
		movements,
		movementSettings,
		pathways,
		activeProgramId: unwrapMaybe(profile)?.active_program_id ?? null,
		plans,
		goals,
		activePlanId: unwrapMaybe(profile)?.active_plan_id ?? null,
		places,
	};
}
