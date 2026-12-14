import { defaultRange } from "@/lib/program/default-prescription";
import type { Movement, SetPrescriptionRow, Slot } from "@/lib/queries/types";

/**
 * The set a variant's own dose starts from when its slot has no prescription: what save_program_day
 * gives a new slot, 8-12 reps or 30-45 seconds for a timed movement.
 */
export function prescriptionTemplate(
	slot: Pick<Slot, "id">,
	movement: Pick<Movement, "measure">,
): SetPrescriptionRow {
	const range = defaultRange(movement.measure);
	return {
		id: "",
		slot_id: slot.id,
		position: 1,
		rep_min: range.min,
		rep_max: range.max,
		load_rule: "none",
		load_value: null,
		rest_seconds: null,
		label: null,
		hold_seconds: null,
		distance_m: null,
	};
}
