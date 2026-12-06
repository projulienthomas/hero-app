// Running an import, from a client passed in (the app's, or a script's against a local database):
// reading what the account holds for the plan (lib/pathway/import-plan.ts), then writing its steps one
// by one with the writes the editors use (inserts under row level security, save_program_day,
// save_slot, save_pathway). Not atomic: a step that fails stops the import, and importing the same
// file again plans only what is missing. The journal's CSV is written in batches of upserts.
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type {
	ExistingMovement,
	ImportContext,
	ImportStep,
	SlotPlan,
} from "../pathway/import-plan.ts";

import { fetchPathways } from "./pathway-rows.ts";
import { fetchAllPages, unwrap, type Client } from "./results.ts";
import type { IndicatorRow, ProgramListItem } from "./types";
import type { Json } from "@/types/database";

/** Progress of a run: steps done out of all, and what is being written */
export type ImportProgress = (
	done: number,
	total: number,
	label: string,
) => void;

const pages = { untilEmpty: true } as const;

/** What the plan of a pathway file needs to know about the account */
export async function readImportContext(
	client: Client,
): Promise<ImportContext> {
	const { data } = await client.auth.getSession();
	const userId = data.session?.user.id;
	if (!userId) throw new Error("Not signed in");
	const [indicators, movements, programs, pathways] = await Promise.all([
		fetchAllPages<IndicatorRow>(
			(from, to) =>
				client
					.from("indicators")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		// The user's movements and the shared library (close to the API's row limit: paged)
		fetchAllPages<ExistingMovement>(
			(from, to) =>
				client
					.from("movements")
					.select("id, name, aliases, owner_id")
					.order("name", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		fetchAllPages<ProgramListItem>(
			(from, to) =>
				client
					.from("programs")
					.select(
						"id, name, created_at, archived_at, program_days(id, name, position, cadence, cadence_count, min_gap_hours, slots(count))",
					)
					.order("created_at", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		fetchPathways(client),
	]);
	return { userId, indicators, movements, programs, pathways };
}

// A day's exercises: the slots in order (save_program_day gives each the default 3 × 8-12), then each
// slot's settings, supersets and sets (save_slot), then the reason of each alternative
async function writeSlots(client: Client, dayId: string, slots: SlotPlan[]) {
	unwrap(
		await client.rpc("save_program_day", {
			p_day_id: dayId,
			p_slots: slots.map((slot) => ({
				movement_id: slot.movement_id,
				alternative_ids: slot.alternatives.map((a) => a.movement_id),
			})),
		}),
	);
	const saved = unwrap(
		await client
			.from("slots")
			.select("id, position")
			.eq("program_day_id", dayId)
			.order("position", { ascending: true }),
	);
	const ids = saved.map((slot) => slot.id);
	for (const [i, slot] of slots.entries()) {
		// The first slot of a superset is the partner of the others
		const partner =
			slot.superset_group === null
				? -1
				: slots.findIndex(
						(other) => other.superset_group === slot.superset_group,
					);
		unwrap(
			await client.rpc("save_slot", {
				p_slot_id: ids[i],
				p_slot: {
					...slot.settings,
					superset_with: partner >= 0 && partner < i ? ids[partner] : null,
				},
				p_sets: slot.sets,
			}),
		);
		for (const alternative of slot.alternatives) {
			if (!alternative.reason) continue;
			unwrap(
				await client
					.from("slot_alternatives")
					.update({ reason: alternative.reason })
					.eq("slot_id", ids[i])
					.eq("movement_id", alternative.movement_id),
			);
		}
	}
}

async function runStep(client: Client, step: ImportStep) {
	switch (step.kind) {
		case "indicator":
			unwrap(await client.from("indicators").insert(step.row));
			return;
		case "movement":
			unwrap(await client.from("movements").insert(step.row));
			return;
		case "program":
			unwrap(await client.from("programs").insert(step.row));
			return;
		case "day":
			unwrap(await client.from("program_days").insert(step.row));
			return;
		case "cadence":
			unwrap(
				await client
					.from("program_days")
					.update({
						cadence: step.cadence,
						cadence_count: step.cadence_count,
						min_gap_hours: step.min_gap_hours,
					})
					.eq("id", step.dayId),
			);
			return;
		case "slots":
			await writeSlots(client, step.dayId, step.slots);
			return;
		case "pathway":
			unwrap(
				await client.rpc("save_pathway", {
					p_id: step.id,
					// A transport document: its shape is checked by the function
					p_pathway: {
						...step.document,
						position: step.position,
					} as unknown as Json,
				}),
			);
			if (step.archived) {
				unwrap(
					await client
						.from("pathways")
						.update({ archived_at: new Date().toISOString() })
						.eq("id", step.id),
				);
			}
			for (const confirmation of step.confirmations) {
				unwrap(
					await client
						.from("pathway_criteria")
						.update({ confirmed_on: confirmation.confirmedOn })
						.eq("id", confirmation.criterionId),
				);
			}
			return;
		case "history":
			// One request each: two transitions of the same day keep their order (created_at)
			for (const transition of step.transitions) {
				unwrap(await client.from("pathway_transitions").insert(transition));
			}
			return;
	}
}

/** Writes the steps of a plan in order; the first failure stops the run */
export async function runImportSteps(
	client: Client,
	steps: ImportStep[],
	onProgress?: ImportProgress,
) {
	for (const [i, step] of steps.entries()) {
		onProgress?.(i, steps.length, step.label);
		await runStep(client, step);
	}
	onProgress?.(steps.length, steps.length, "");
}

const ENTRY_BATCH = 500;

/**
 * Writes a journal import: the new indicators, then the values in batches, each an upsert on
 * (indicator, day) as when a value is entered. Every value was checked before: the database would
 * refuse a whole batch for one bad value.
 */
export async function runJournalImport(
	client: Client,
	input: { created: Indicator[]; writes: Entry[] },
	onProgress?: ImportProgress,
) {
	const batches = Math.ceil(input.writes.length / ENTRY_BATCH);
	const total = (input.created.length > 0 ? 1 : 0) + batches;
	let done = 0;
	if (input.created.length > 0) {
		onProgress?.(done, total, "Nouveaux indicateurs");
		unwrap(await client.from("indicators").insert(input.created));
		done += 1;
	}
	for (let from = 0; from < input.writes.length; from += ENTRY_BATCH) {
		onProgress?.(done, total, "Valeurs du journal");
		unwrap(
			await client
				.from("indicator_entries")
				.upsert(input.writes.slice(from, from + ENTRY_BATCH), {
					onConflict: "indicator_id,entry_date",
				}),
		);
		done += 1;
	}
	onProgress?.(total, total, "");
}
