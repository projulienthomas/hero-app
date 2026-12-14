import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import {
	newRecords,
	type NewRecord,
	type RecordRow,
} from "@/lib/motivation/records";

import { fetchAllPages, queryKeys, unwrap } from "./client";

// Personal records (lib/motivation/records.ts) are computed from the logged sets: no table holds them.

const SELECT =
	"movement_id, session_id, created_at, sessions(date_session), movement:movements(name, measure, load_type, owner_id), logged_sets(kind, reps, weight, duration_seconds, hold_seconds, distance_m)";

type RawRow = Omit<RecordRow, "movement"> & {
	movement: {
		name: string;
		measure: string;
		load_type: string;
		owner_id: string | null;
	} | null;
};

/** The rows with the user's load type of a library movement applied (lib/movement-settings.ts) */
async function withLoadTypes(rows: RawRow[]): Promise<RecordRow[]> {
	const settings = unwrap(
		await supabase.from("movement_settings").select("movement_id, load_type"),
	);
	const loadTypes = new Map(
		settings.flatMap((row) =>
			row.load_type ? [[row.movement_id, row.load_type] as const] : [],
		),
	);
	return rows.map((row) => ({
		...row,
		movement: row.movement
			? {
					name: row.movement.name,
					measure: row.movement.measure,
					load_type:
						row.movement.owner_id === null
							? (loadTypes.get(row.movement_id) ?? row.movement.load_type)
							: row.movement.load_type,
				}
			: null,
	}));
}

/** Every logged exercise of the user with its sets: what the records and the trophies section read */
export function useRecordRows() {
	return useQuery({
		queryKey: [...queryKeys.exercises, "records"],
		queryFn: async (): Promise<RecordRow[]> =>
			withLoadTypes(
				await fetchAllPages<RawRow>((first, last) =>
					supabase
						.from("logged_exercises")
						.select(SELECT)
						.order("created_at", { ascending: true })
						.order("id", { ascending: true })
						.range(first, last),
				),
			),
	});
}

/**
 * The records a session beat, read once it is finished: its movements' whole history. A failure reads
 * as no record: the session is saved, the celebration is only missed.
 */
export async function fetchNewRecords(sessionId: string): Promise<NewRecord[]> {
	try {
		const own = unwrap(
			await supabase
				.from("logged_exercises")
				.select("movement_id")
				.eq("session_id", sessionId),
		);
		const movementIds = [...new Set(own.map((row) => row.movement_id))];
		if (movementIds.length === 0) return [];
		const rows = await fetchAllPages<RawRow>((first, last) =>
			supabase
				.from("logged_exercises")
				.select(SELECT)
				.in("movement_id", movementIds)
				.order("created_at", { ascending: true })
				.order("id", { ascending: true })
				.range(first, last),
		);
		return newRecords(await withLoadTypes(rows), sessionId);
	} catch {
		return [];
	}
}
