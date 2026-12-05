import { useMutation } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import type { ExportProgram, ExportSession } from "@/lib/journal/export";

import { fetchAllPages, unwrapMaybe } from "./client";
import type { IndicatorEntry, IndicatorRow } from "./types";

// Names instead of ids: the export is read by a person or a language model
const PROGRAMS_SELECT =
	"id, name, program_days(name, position, cadence, cadence_count, min_gap_hours, slots(position, is_key_lift, superset_group, progression_rule, rest_seconds, rest_per_side, tempo, note, finisher_kind, finisher_count, finisher_load_step, finisher_rest_seconds, movement:movements!slots_movement_id_fkey(name), finisher_movement:movements!slots_finisher_movement_id_fkey(name), alternatives:slot_alternatives(position, reason, movement:movements(name)), set_prescriptions(position, rep_min, rep_max, load_rule, load_value, rest_seconds, label)))";

const SESSIONS_SELECT =
	"date_session, label, body_weight, comment, is_done, program_day:program_days(name, program:programs(name)), logged_exercises(created_at, comment, movement:movements(name), logged_sets(set_order, kind, side, weight, reps, duration_seconds, target_weight, target_rep_min, target_rep_max, target_reason))";

// Sessions carry their exercises and sets: smaller pages keep each answer light
const SESSIONS_PAGE_SIZE = 100;

export type ExportRows = {
	indicators: IndicatorRow[];
	entries: IndicatorEntry[];
	programs: ExportProgram[];
	activeProgramId: string | null;
	sessions: ExportSession[];
};

export type ExportScope = "all" | "journal";

const exportPage = { untilEmpty: true } as const;

// The journal: indicators and every value entered
async function fetchJournalRows() {
	const [indicators, entries] = await Promise.all([
		fetchAllPages<IndicatorRow>(
			(from, to) =>
				supabase
					.from("indicators")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchAllPages<IndicatorEntry>(
			(from, to) =>
				supabase
					.from("indicator_entries")
					.select("indicator_id, entry_date, value_number, value_text")
					.order("entry_date", { ascending: true })
					.order("indicator_id", { ascending: true })
					.range(from, to),
			exportPage,
		),
	]);
	return { indicators, entries };
}

// Everything the export holds, each list read page by page until an empty page (the API returns at
// most 1000 rows per request). Embedded rows (a program's days, a session's sets) are not limited.
// The CSV only needs the journal: programs and sessions are then left out.
async function fetchExportRows(scope: ExportScope): Promise<ExportRows> {
	const journal = fetchJournalRows();
	if (scope === "journal") {
		return {
			...(await journal),
			programs: [],
			sessions: [],
			activeProgramId: null,
		};
	}
	const [rows, programs, sessions, profile] = await Promise.all([
		journal,
		fetchAllPages<ExportProgram>(
			(from, to) =>
				supabase
					.from("programs")
					.select(PROGRAMS_SELECT)
					.order("created_at", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			exportPage,
		),
		fetchAllPages<ExportSession>(
			(from, to) =>
				supabase
					.from("sessions")
					.select(SESSIONS_SELECT)
					.order("date_session", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			{ ...exportPage, pageSize: SESSIONS_PAGE_SIZE },
		),
		supabase.from("profiles").select("active_program_id").maybeSingle(),
	]);
	return {
		...rows,
		programs,
		sessions,
		activeProgramId: unwrapMaybe(profile)?.active_program_id ?? null,
	};
}

// Reads the user's data for an export. A mutation: it runs when asked and is never cached.
export function useExportRows() {
	return useMutation({ mutationFn: fetchExportRows });
}
