// The progression rule of a slot and its step. save_slot predates the duration and volume_then_load
// rules and refuses them: it is sent the rule only when it knows it, and the rule with its step are then
// written on the slot row itself (row level security keeps it the owner's). Takes the client as a
// parameter, like the import. The effort tolerance is written the same way.
import type { ProgressionRule } from "../progression/engine.ts";
import { toleranceToSave, type Tolerance } from "../session/tolerance.ts";
import type { Json } from "@/types/database";
import { unwrap, type Client } from "./results.ts";

const SAVE_SLOT_RULES: ProgressionRule[] = ["per_set", "all_sets", "manual"];

/** The rule as save_slot takes it: left out (the slot keeps its own) when save_slot does not know it */
export function ruleForSaveSlot(rule: ProgressionRule): {
	progression_rule?: ProgressionRule;
} {
	return SAVE_SLOT_RULES.includes(rule) ? { progression_rule: rule } : {};
}

/** Whether the slot row needs a write after save_slot: a rule it does not know, or a step */
export function needsRuleWrite(
	rule: ProgressionRule,
	step: number | null | undefined,
): boolean {
	return !SAVE_SLOT_RULES.includes(rule) || (step ?? null) !== null;
}

/** Writes the rule and its step (kept only for the duration rule) on the slot */
export async function writeProgressionRule(
	client: Client,
	slotId: string,
	rule: ProgressionRule,
	step: number | null | undefined,
) {
	unwrap(
		await client
			.from("slots")
			.update({
				progression_rule: rule,
				progression_step: rule === "duration" ? (step ?? null) : null,
			})
			.eq("id", slotId),
	);
}

/** Writes the effort tolerance on the slot (save_slot does not know it): null clears it */
export async function writeTolerance(
	client: Client,
	slotId: string,
	tolerance: Tolerance | null,
) {
	unwrap(
		await client
			.from("slots")
			.update({ tolerance: toleranceToSave(tolerance) as Json | null })
			.eq("id", slotId),
	);
}
