// About how long a session takes, from what its program day asks: the sets, their rests and the time to
// change exercise. An estimate shown as « Environ 6 min », never kept nor compared to anything. Pure,
// unit-tested with `npm test`.
import { defaultRange, type Measure } from "../program/default-prescription.ts";

/** What the estimate reads of a slot (a slot of useProgramDays fits) */
export type TimedSlot = {
	rest_seconds: number | null;
	movement: { measure: Measure; unilateral: boolean };
	set_prescriptions: {
		rep_min: number | null;
		rep_max: number | null;
		hold_seconds: number | null;
		distance_m: number | null;
	}[];
};

/** A rep without a hold, a meter walked, and the time to set up an exercise, in seconds */
const REP_SECONDS = 4;
const METER_SECONDS = 1;
const SETUP_SECONDS = 20;
/** Sets of a slot without prescriptions, as a session runs it */
const DEFAULT_SET_COUNT = 3;

function setSeconds(
	set: TimedSlot["set_prescriptions"][number],
	measure: Measure,
): number {
	if (set.distance_m) return set.distance_m * METER_SECONDS;
	const range = defaultRange(measure);
	const min = set.rep_min ?? set.rep_max ?? range.min;
	const max = set.rep_max ?? set.rep_min ?? range.max;
	const middle = (min + max) / 2;
	if (measure === "duration") return middle;
	return middle * Math.max(REP_SECONDS, set.hold_seconds ?? 0);
}

/** The minutes a day takes, at least 1 and rounded to 5 from 10 on; null without an exercise */
export function estimatedMinutes(slots: TimedSlot[]): number | null {
	if (slots.length === 0) return null;
	const seconds = slots.reduce((total, slot) => {
		const sets =
			slot.set_prescriptions.length > 0
				? slot.set_prescriptions
				: Array.from({ length: DEFAULT_SET_COUNT }, () => ({
						rep_min: null,
						rep_max: null,
						hold_seconds: null,
						distance_m: null,
					}));
		const effort = sets.reduce(
			(sum, set) => sum + setSeconds(set, slot.movement.measure),
			0,
		);
		const rests = (sets.length - 1) * (slot.rest_seconds ?? 0);
		return (
			total +
			SETUP_SECONDS +
			effort * (slot.movement.unilateral ? 2 : 1) +
			rests
		);
	}, 0);
	return roundedMinutes(seconds / 60);
}

function roundedMinutes(minutes: number): number {
	return minutes < 10
		? Math.max(1, Math.round(minutes))
		: Math.round(minutes / 5) * 5;
}

/** Seconds to answer one question of the journal */
const QUESTION_SECONDS = 4;

/** The minutes a number of journal questions takes */
export const journalMinutes = (questions: number) =>
	roundedMinutes((questions * QUESTION_SECONDS) / 60);

/** "Environ 6 min", "Environ 1 h 10" */
export function aboutText(minutes: number): string {
	if (minutes < 60) return `Environ ${minutes}\u00a0min`;
	const rest = minutes % 60;
	const hours = `${Math.floor(minutes / 60)}\u00a0h`;
	return `Environ ${rest === 0 ? hours : `${hours}\u00a0${String(rest).padStart(2, "0")}`}`;
}
