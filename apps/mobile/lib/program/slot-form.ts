// The checks of a slot's settings form before save_slot: the rest, each set's range, rest, load step,
// hold and distance, the finisher, the effort cap and the effort tolerance. Each problem is tied to the field it concerns so the form can show it there.
// Pure, unit-tested with `npm test`.
import { parseOptional, type FieldIssue } from "../form.ts";
import { formatNumber } from "../journal/values.ts";

/** The fields a problem can point at: `set:<index>` for one set of the list */
export type SlotFormField =
	| "rest"
	| "effort-cap"
	| "tolerance"
	| `set:${number}`
	| "finisher"
	| "finisher-movement"
	| "progression-step";

/** The text inputs of one set; `set:<index>:<input>` names the input a set's problem points at */
export type SetInput =
	| "repMin"
	| "repMax"
	| "rest"
	| "load"
	| "hold"
	| "distance";

/** A problem of the form; a set's problem also names the input to focus */
export type SlotFormIssue = FieldIssue<SlotFormField> & {
	input?: `set:${number}:${SetInput}`;
};

/** What the checks read of the form: the texts as typed */
export type SlotFormInput = {
	/** The progression rule chosen, and the duration rule's step as typed (missing: not checked) */
	progressionRule?: string;
	progressionStep?: string;
	restSeconds: string;
	finisherKind: string | null;
	finisherCount: string;
	finisherLoadStep: string;
	finisherRestSeconds: string;
	finisherMovementId: string | null;
	/** Absent in older callers: no cap */
	effortCap?: string;
	/** The effort tolerance as typed; absent in older callers: none */
	tolerancePainMax?: string;
	toleranceRecoveryMinutes?: string;
	sets: {
		repMin: string;
		repMax: string;
		loadRule: string;
		loadValue: string;
		restSeconds: string;
		/** Absent in older callers: no hold */
		holdSeconds?: string;
		distanceM?: string;
	}[];
};

/** A stored load (a set's load step, a finisher's) as the form shows it: "2,5", "" when there is none */
export function loadText(value: number | null): string {
	return value === null ? "" : formatNumber(value);
}

/** A set as save_slot takes it: the first one has no load rule, "same" has no value */
export function parsedSet<S extends SlotFormInput["sets"][number]>(
	set: S,
	index: number,
) {
	return {
		repMin: parseOptional(set.repMin),
		repMax: parseOptional(set.repMax),
		loadRule: index === 0 ? ("none" as const) : (set.loadRule as S["loadRule"]),
		loadValue:
			index === 0 || set.loadRule === "same"
				? null
				: parseOptional(set.loadValue),
		restSeconds: parseOptional(set.restSeconds),
		holdSeconds: parseOptional(set.holdSeconds ?? ""),
		distanceM: parseOptional(set.distanceM ?? ""),
	};
}

/** The duration rule's step, in seconds: the database's bound */
const MAX_STEP = 600;

const isWholeOrEmpty = (n: number | null) =>
	n === null || (Number.isInteger(n) && n >= 0);

/** Every problem of the form, in the order of the screen; empty when it can be saved */
export function slotFormIssues(form: SlotFormInput): SlotFormIssue[] {
	const issues: SlotFormIssue[] = [];
	form.sets.forEach((set, index) => {
		const parsed = parsedSet(set, index);
		const field: SlotFormField = `set:${index}`;
		const notWhole = (
			[
				["repMin", parsed.repMin],
				["repMax", parsed.repMax],
				["rest", parsed.restSeconds],
			] as const
		).find(([, n]) => !isWholeOrEmpty(n));
		if (notWhole) {
			issues.push({
				field,
				input: `set:${index}:${notWhole[0]}`,
				message: "Les reps et le repos sont des nombres entiers positifs.",
			});
		} else if (parsed.loadValue !== null && Number.isNaN(parsed.loadValue)) {
			issues.push({
				field,
				input: `set:${index}:load`,
				message: "La charge doit être un nombre.",
			});
		} else if (
			parsed.repMin !== null &&
			parsed.repMax !== null &&
			parsed.repMax < parsed.repMin
		) {
			issues.push({
				field,
				input: `set:${index}:repMax`,
				message: "Le maximum ne peut pas être sous le minimum.",
			});
		} else if (
			parsed.holdSeconds !== null &&
			!(
				Number.isInteger(parsed.holdSeconds) &&
				parsed.holdSeconds >= 1 &&
				parsed.holdSeconds <= 3600
			)
		) {
			issues.push({
				field,
				input: `set:${index}:hold`,
				message: "La tenue est un nombre entier de secondes, de 1 à 3 600.",
			});
		} else if (
			parsed.distanceM !== null &&
			!(Number.isFinite(parsed.distanceM) && parsed.distanceM > 0)
		) {
			issues.push({
				field,
				input: `set:${index}:distance`,
				message: "La distance est un nombre de mètres positif.",
			});
		}
	});
	if (form.progressionRule === "duration") {
		const step = parseOptional(form.progressionStep ?? "");
		if (
			step === null ||
			!Number.isInteger(step) ||
			step < 1 ||
			step > MAX_STEP
		) {
			issues.push({
				field: "progression-step",
				message: `Indique de combien de secondes monter, de 1 à ${MAX_STEP}.`,
			});
		}
	}
	if (!isWholeOrEmpty(parseOptional(form.restSeconds))) {
		issues.push({
			field: "rest",
			message: "Le repos est un nombre entier de secondes.",
		});
	}
	const finisherNumbers = [
		form.finisherCount,
		form.finisherLoadStep,
		form.finisherRestSeconds,
	].map(parseOptional);
	if (
		form.finisherKind &&
		finisherNumbers.some((n) => n !== null && (Number.isNaN(n) || n < 0))
	) {
		issues.push({
			field: "finisher",
			message: "Les nombres du finisher doivent être positifs.",
		});
	}
	const effortCap = parseOptional(form.effortCap ?? "");
	if (
		effortCap !== null &&
		!(Number.isFinite(effortCap) && effortCap >= 0 && effortCap <= 10)
	) {
		issues.push({
			field: "effort-cap",
			message: "Le plafond d’effort est un nombre de 0 à 10.",
		});
	}
	const painMax = parseOptional(form.tolerancePainMax ?? "");
	const recovery = parseOptional(form.toleranceRecoveryMinutes ?? "");
	if (
		painMax !== null &&
		!(Number.isFinite(painMax) && painMax >= 0 && painMax <= 10)
	) {
		issues.push({
			field: "tolerance",
			message: "La douleur tolérée est un nombre de 0 à 10.",
		});
	} else if (
		recovery !== null &&
		!(Number.isInteger(recovery) && recovery >= 1 && recovery <= 1440)
	) {
		issues.push({
			field: "tolerance",
			message:
				"Le temps pour revenir est un nombre entier de minutes, de 1 à 1440.",
		});
	}
	if (form.finisherKind === "switch" && !form.finisherMovementId) {
		issues.push({
			field: "finisher-movement",
			message: "Choisis l’exercice sur lequel enchaîner.",
		});
	}
	return issues;
}
