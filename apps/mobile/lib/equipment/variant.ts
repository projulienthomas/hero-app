// A variant's own dose (ADR-0012): an alternative of a slot can say its number of sets, its range (seconds
// for a timed movement), its hold, its load (a band level for an elastic movement) and a label. A value it
// does not say comes from the slot. Pure, unit-tested with `npm test`.

/** The dose columns of a `slot_alternatives` row */
export type VariantDose = {
	label?: string | null;
	set_count?: number | null;
	rep_min?: number | null;
	rep_max?: number | null;
	hold_seconds?: number | null;
	load_kg?: number | null;
};

/** What a variant's dose replaces in a set prescription */
type PrescriptionShape = {
	position: number;
	rep_min: number | null;
	rep_max: number | null;
	hold_seconds?: number | null;
	load_rule: "none" | "same" | "percent" | "step";
	load_value: number | null;
	label?: string | null;
	distance_m?: number | null;
};

/** The variant says something of its dose */
export function hasOwnDose(dose: VariantDose) {
	return (
		dose.set_count != null ||
		dose.rep_min != null ||
		dose.rep_max != null ||
		dose.hold_seconds != null ||
		dose.load_kg != null
	);
}

/**
 * The set prescriptions of the slot as the variant does them: as many sets as the variant says (the
 * last prescription repeated, or the first ones kept), each with the variant's range and hold when it
 * gives them. A range the variant gives replaces the slot's label and distance: they described the
 * slot's movement. The load stays relative (same as the set before).
 */
export function variantPrescriptions<P extends PrescriptionShape>(
	prescriptions: P[],
	dose: VariantDose,
	template: P,
): P[] {
	if (!hasOwnDose(dose)) return prescriptions;
	const base = prescriptions.length > 0 ? prescriptions : [template];
	const count = dose.set_count ?? base.length;
	const ownRange = dose.rep_min != null || dose.rep_max != null;
	return Array.from({ length: count }, (_, i) => {
		const from = base[Math.min(i, base.length - 1)];
		return {
			...from,
			position: i + 1,
			rep_min: ownRange ? (dose.rep_min ?? dose.rep_max ?? null) : from.rep_min,
			rep_max: ownRange ? (dose.rep_max ?? dose.rep_min ?? null) : from.rep_max,
			hold_seconds: dose.hold_seconds ?? from.hold_seconds ?? null,
			label: ownRange ? null : (from.label ?? null),
			distance_m: ownRange ? null : (from.distance_m ?? null),
			// Repeated sets keep the load of the set before; the first one keeps its own rule
			load_rule: i < base.length ? from.load_rule : "same",
			load_value: i < base.length ? from.load_value : null,
		};
	});
}

/** The alternative of a slot done this session, if any */
export function alternativeDone<
	A extends { movement: { id: string } },
>(alternatives: A[], movementId: string | null | undefined): A | null {
	if (!movementId) return null;
	return alternatives.find((a) => a.movement.id === movementId) ?? null;
}

/**
 * The slot with the set prescriptions of the variant done this session. Its movement stays the slot's:
 * which movement is done is the session's swap.
 */
export function slotWithVariantDose<
	P extends PrescriptionShape,
	S extends {
		id: string;
		set_prescriptions: P[];
		alternatives: (VariantDose & { movement: { id: string } })[];
	},
>(slot: S, movementId: string | null | undefined, template: P): S {
	const alternative = alternativeDone(slot.alternatives, movementId);
	if (!alternative || !hasOwnDose(alternative)) return slot;
	return {
		...slot,
		set_prescriptions: variantPrescriptions(
			slot.set_prescriptions,
			alternative,
			template,
		),
	};
}

/**
 * The slot as the variant done this session makes it: the variant's movement in place of the slot's, with
 * its dose. The « Routine express » reads a slot this way; the slot's id stays, so the logged exercise
 * keeps its slot. Without a variant (or with the slot's own movement), the slot itself.
 */
export function slotAsVariant<
	M extends { id: string },
	P extends PrescriptionShape,
	S extends {
		id: string;
		movement_id: string;
		movement: M;
		set_prescriptions: P[];
		alternatives: (VariantDose & { movement: M })[];
	},
>(slot: S, movementId: string | null | undefined, template: P): S {
	const alternative = alternativeDone(slot.alternatives, movementId);
	if (!alternative) return slot;
	return {
		...slotWithVariantDose(slot, movementId, template),
		movement: alternative.movement,
		movement_id: alternative.movement.id,
	};
}

/** The form of a variant's dose, as typed: an empty field takes the slot's value */
export type DoseForm = {
	label: string;
	setCount: string;
	repMin: string;
	repMax: string;
	hold: string;
	load: string;
};

export function doseForm(dose: VariantDose): DoseForm {
	const text = (value: number | null | undefined) =>
		value == null ? "" : String(value).replace(".", ",");
	return {
		label: dose.label ?? "",
		setCount: text(dose.set_count),
		repMin: text(dose.rep_min),
		repMax: text(dose.rep_max),
		hold: text(dose.hold_seconds),
		load: text(dose.load_kg),
	};
}

const readNumber = (text: string) =>
	text.trim() === "" ? null : Number(text.replace(",", "."));
const wholeIn = (value: number | null, min: number, max: number) =>
	value === null || (Number.isInteger(value) && value >= min && value <= max);

/**
 * The dose a form says, or the first problem in French. Every value is optional: the variant then
 * takes the slot's.
 */
export function readDoseForm(
	form: DoseForm,
):
	| { dose: Required<VariantDose>; problem: null }
	| { dose: null; problem: string } {
	const label = form.label.trim();
	const setCount = readNumber(form.setCount);
	const repMin = readNumber(form.repMin);
	const repMax = readNumber(form.repMax);
	const hold = readNumber(form.hold);
	const load = readNumber(form.load);
	const problem =
		label.length > 60
			? "Le libellé fait 60 caractères au plus."
			: !wholeIn(setCount, 1, 20)
				? "Le nombre de séries est un entier de 1 à 20."
				: !wholeIn(repMin, 1, 86400) || !wholeIn(repMax, 1, 86400)
					? "La fourchette se compte en nombres entiers positifs."
					: repMin !== null && repMax !== null && repMin > repMax
						? "Le haut de la fourchette vaut au moins le bas."
						: !wholeIn(hold, 1, 3600)
							? "La tenue est un nombre entier de secondes, de 1 à 3 600."
							: load !== null && !(load >= 0 && load <= 1000)
								? "La charge va de 0 à 1 000."
								: null;
	if (problem) return { dose: null, problem };
	return {
		dose: {
			label: label === "" ? null : label,
			set_count: setCount,
			rep_min: repMin,
			rep_max: repMax,
			hold_seconds: hold,
			load_kg: load,
		},
		problem: null,
	};
}
