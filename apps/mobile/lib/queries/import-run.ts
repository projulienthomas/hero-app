// Running an import, from a client passed in (the app's, or a script's against a local database):
// reading what the account holds for the plan (lib/pathway/import-plan.ts), then writing its steps one
// by one with the writes the editors use (inserts under row level security, save_program_day,
// save_slot, save_pathway, upserts of journal values, save_exercise for a session's exercises). Not
// atomic: a step that fails stops the import, and importing the same file again plans only what is
// missing. The journal's CSV is written in batches of upserts.
import type {
	ExistingMovementSetting,
	ExistingSession,
	SessionWrite,
} from "../import/records-plan.ts";
import type { Indicator } from "../journal/indicators.ts";
import { entryRow, type Entry } from "../journal/values.ts";
import {
	ENTRY_BATCH,
	type ExistingMovement,
	type ExistingSlot,
	type ImportContext,
	type ImportStep,
	type SlotPlan,
} from "../pathway/import-plan.ts";

import { fetchPathways } from "./pathway-rows.ts";
import { fetchAllPages, unwrap, unwrapMaybe, type Client } from "./results.ts";
import {
	needsRuleWrite,
	ruleForSaveSlot,
	writeProgressionRule,
	writeTolerance,
} from "./slot-rule.ts";
import type {
	GoalRow,
	IndicatorEntry,
	IndicatorRow,
	PlaceRow,
	PlanRow,
	ProgramListItem,
} from "./types";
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
	const [
		indicators,
		movements,
		programs,
		pathways,
		entries,
		movementSettings,
		sessions,
		slots,
		plans,
		goals,
		profile,
		places,
	] = await Promise.all([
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
					.select("id, name, aliases, owner_id, measure, equipment, primary_muscles")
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
						"id, name, created_at, archived_at, plan_id, program_days(id, name, position, cadence, cadence_count, min_gap_hours, execution_mode, slots(count))",
					)
					.order("created_at", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		fetchPathways(client),
		// What a complete export is compared with: the journal, the settings, the sessions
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
			pages,
		),
		fetchAllPages<ExistingMovementSetting>(
			(from, to) =>
				client
					.from("movement_settings")
					.select("movement_id, unilateral, increment_kg, load_type")
					.order("movement_id", { ascending: true })
					.range(from, to),
			pages,
		),
		fetchAllPages<ExistingSession>(
			(from, to) =>
				client
					.from("sessions")
					.select(
						"id, date_session, label, program_day_id, logged_exercises(movement_id, created_at)",
					)
					.order("date_session", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		// The slots as configured: a day an import left unconfigured is finished (import-plan.ts)
		fetchAllPages<ExistingSlot>(
			(from, to) =>
				client
					.from("slots")
					.select(
						"id, program_day_id, position, movement_id, superset_group, progression_rule, progression_step, rest_seconds, rest_per_side, tempo, note, cues, effort_cap, tolerance, is_key_lift, finisher_kind, finisher_count, finisher_load_step, finisher_rest_seconds, finisher_movement_id, set_prescriptions(position, rep_min, rep_max, load_rule, load_value, rest_seconds, label, hold_seconds, distance_m), slot_alternatives(movement_id, position, reason, label, set_count, rep_min, rep_max, hold_seconds, load_kg)",
					)
					.order("program_day_id", { ascending: true })
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		// Plans and goals, matched by name and title (ADR-0011)
		fetchAllPages<PlanRow>(
			(from, to) =>
				client
					.from("plans")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		fetchAllPages<GoalRow>(
			(from, to) =>
				client
					.from("goals")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
		client.from("profiles").select("active_plan_id").maybeSingle(),
		// Places, matched by name (ADR-0013); also what an imported program is checked against
		fetchAllPages<PlaceRow>(
			(from, to) =>
				client
					.from("places")
					.select("*")
					.order("position", { ascending: true })
					.order("id", { ascending: true })
					.range(from, to),
			pages,
		),
	]);
	return {
		userId,
		indicators,
		movements,
		programs,
		pathways,
		entries,
		movementSettings,
		sessions,
		slots,
		plans,
		goals,
		activePlanId: unwrapMaybe(profile)?.active_plan_id ?? null,
		places,
	};
}

// A few sessions: the new ones in one insert, then each exercise with its sets, in the file's order
// (save_exercise, with the id the plan chose: a call repeated after a lost answer writes it once)
async function writeSessions(client: Client, sessions: SessionWrite[]) {
	const rows = sessions.flatMap((session) =>
		session.row ? [session.row] : [],
	);
	if (rows.length > 0) unwrap(await client.from("sessions").insert(rows));
	for (const session of sessions) {
		for (const exercise of session.exercises) {
			unwrap(
				await client.rpc("save_exercise", {
					p_id: exercise.id,
					p_session_id: exercise.session_id,
					p_movement_id: exercise.movement_id,
					p_comment: exercise.comment ?? undefined,
					p_effort: exercise.effort,
					p_feel: exercise.feel as Json | undefined,
					// A transport document: its shape is checked by the function
					p_sets: exercise.sets as unknown as Json,
				}),
			);
		}
	}
}

// A day's exercises: the slots in order (save_program_day gives each the default 3 sets of 8-12, or of
// 30-45 seconds for a timed movement), then each slot's settings, supersets and sets (save_slot), then
// the reason of each alternative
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
	await configureSlots(
		client,
		saved.map((slot) => slot.id),
		slots,
	);
}

// The settings, supersets and sets of a day's slots (save_slot), then the reason of each alternative.
// Also run alone on slots an import cut short left as save_program_day made them.
async function configureSlots(
	client: Client,
	ids: string[],
	slots: SlotPlan[],
) {
	for (const [i, slot] of slots.entries()) {
		// The first slot of a superset is the partner of the others
		const partner =
			slot.superset_group === null
				? -1
				: slots.findIndex(
						(other) => other.superset_group === slot.superset_group,
					);
		const {
			progression_rule: rule,
			progression_step: step,
			tolerance,
			...settings
		} = slot.settings;
		unwrap(
			await client.rpc("save_slot", {
				p_slot_id: ids[i],
				p_slot: {
					...settings,
					...ruleForSaveSlot(rule),
					superset_with: partner >= 0 && partner < i ? ids[partner] : null,
				},
				p_sets: slot.sets,
			}),
		);
		if (needsRuleWrite(rule, step)) {
			await writeProgressionRule(client, ids[i], rule, step);
		}
		if (tolerance) await writeTolerance(client, ids[i], tolerance);
		for (const alternative of slot.alternatives) {
			if (!alternative.reason && !alternative.dose) continue;
			unwrap(
				await client
					.from("slot_alternatives")
					.update({
						...(alternative.reason ? { reason: alternative.reason } : {}),
						...(alternative.dose ?? {}),
					})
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
		case "indicator_condition":
			unwrap(
				await client.from("indicators").update(step.changes).eq("id", step.id),
			);
			return;
		case "indicator_help":
			// Only an indicator still without help: the user's own is never replaced
			unwrap(
				await client
					.from("indicators")
					.update({ help: step.help })
					.eq("id", step.id)
					.is("help", null),
			);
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
		case "mode":
			unwrap(
				await client
					.from("program_days")
					.update({ execution_mode: step.mode })
					.eq("id", step.dayId),
			);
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
		case "slot_settings":
			await configureSlots(client, step.slotIds, step.slots);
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
		case "pathway_reminders":
			unwrap(await client.from("pathway_reminders").insert(step.rows));
			return;
		case "movement_settings":
			unwrap(await client.from("movement_settings").insert(step.rows));
			return;
		case "entries":
			unwrap(
				await client.from("indicator_entries").upsert(step.rows.map(entryRow), {
					onConflict: "indicator_id,entry_date",
				}),
			);
			return;
		case "sessions":
			await writeSessions(client, step.sessions);
			return;
		case "places":
			unwrap(await client.from("places").insert(step.rows));
			return;
		case "plan":
			unwrap(await client.from("plans").insert(step.row));
			return;
		case "plan_links":
			for (const link of step.links) {
				unwrap(
					await client
						.from(link.table)
						.update({ plan_id: link.plan_id })
						.eq("id", link.id),
				);
			}
			return;
		case "goals":
			unwrap(
				await client.from("goals").insert(
					step.rows.map((row) => ({
						...row,
						target_config: row.target_config as Json,
					})),
					// A goal without `created_at` takes the database's default, not null
					{ defaultToNull: false },
				),
			);
			return;
		case "active_plan":
			unwrap(
				await client
					.from("profiles")
					.update({ active_plan_id: step.planId })
					.eq("id", step.userId),
			);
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
				.upsert(input.writes.slice(from, from + ENTRY_BATCH).map(entryRow), {
					onConflict: "indicator_id,entry_date",
				}),
		);
		done += 1;
	}
	onProgress?.(total, total, "");
}
