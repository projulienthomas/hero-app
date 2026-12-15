// The session screen as one list: the exercises logged, the slots of the day the guided session holds
// on the phone (ADR-0002), the slots still to do in program order, and the one main action the screen
// offers. Pure, unit-tested with `npm test`.
import { numberedWorkingSets, type StoredSet } from "../logged-sets.ts";
import {
	distanceText,
	durationText,
	slotDoseLine,
	type DoseSet,
} from "../program/dose-text.ts";
import type { Measure } from "../program/default-prescription.ts";

/** What the list reads of a slot of the session's day */
export type ListSlot = {
	id: string;
	movement_id: string;
	effort_cap?: number | null;
	rest_seconds?: number | null;
	set_prescriptions: DoseSet[];
	movement: { id: string; name: string; measure: Measure; unilateral: boolean };
	alternatives: { movement: { id: string; name: string } }[];
};

type ListSet = Pick<
	StoredSet,
	"set_order" | "kind" | "weight" | "reps" | "side" | "duration_seconds"
> & { hold_seconds?: number | null; distance_m?: number | null };

/** What the list reads of an exercise logged in the session */
export type ListLogged = {
	id: string;
	slot_id: string | null;
	movement_id: string;
	movement: { name: string };
	logged_sets: ListSet[];
};

export type SessionRow =
	/** Logged: opens it */
	| { kind: "logged"; id: string; name: string; summary: string }
	/** Sets done in the guided session, still on the phone: resumes it */
	| { kind: "started"; slotId: string; name: string; isNext: boolean }
	/** To do: logs it by hand */
	| {
			kind: "todo";
			slotId: string;
			movementId: string;
			name: string;
			dose: string;
			alternatives: number;
			isNext: boolean;
	  };

export type SessionList = {
	rows: SessionRow[];
	/** Exercises logged (a slot of the day or one added) */
	done: number;
	/** Slots of the day whose sets are still on the phone */
	started: number;
	/** The day's slots and the exercises added */
	total: number;
	/** The first slot not logged, where the guided session resumes; null when none is left */
	next: { slotId: string; name: string } | null;
};

const plain = (n: number) =>
	String(Math.round(n * 1000) / 1000).replace(".", ",");

/** One working set as it reads in a line: « 10 × 12,5 kg », « 8 reps », « 30 s », « G 10 × 5 kg » */
function setText(set: ListSet): string {
	const side = set.side === "left" ? "G " : set.side === "right" ? "D " : "";
	const load = set.weight > 0 ? ` × ${plain(set.weight)} kg` : "";
	if (set.duration_seconds != null)
		return `${side}${durationText(set.duration_seconds)}${load}`;
	if (set.distance_m) return `${side}${distanceText(set.distance_m)}${load}`;
	if (set.hold_seconds) {
		const word = set.reps === 1 ? "tenue" : "tenues";
		return `${side}${set.reps} ${word} de ${durationText(set.hold_seconds)}${load}`;
	}
	return load ? `${side}${set.reps}${load}` : `${side}${set.reps} reps`;
}

/** The working sets of a logged exercise in one line: « 10 × 12,5 kg · 9 × 12,5 kg » */
export function loggedSummary(sets: ListSet[]): string {
	const working = numberedWorkingSets(sets);
	if (working.length === 0) return "Aucune série de travail";
	return working.map(setText).join(" · ");
}

/** A logged exercise counts for a slot when it was logged for it, or is its movement */
function isForSlot(logged: ListLogged, slot: ListSlot): boolean {
	return logged.slot_id === slot.id || logged.movement_id === slot.movement_id;
}

/**
 * The rows of the session screen. `slots`: the day's slots in program order (null for a free session, or
 * a day no longer found); `draftSlotIds`: the slots with sets in the guided session's draft; a session
 * done lists only what was logged.
 */
export function sessionList(input: {
	slots: ListSlot[] | null;
	logged: ListLogged[];
	draftSlotIds: string[];
	isDone: boolean;
}): SessionList {
	const slots = input.slots ?? [];
	const loggedRows: SessionRow[] = input.logged.map((logged) => ({
		kind: "logged",
		id: logged.id,
		name: logged.movement.name,
		summary: loggedSummary(logged.logged_sets),
	}));
	const extras = input.logged.filter(
		(logged) => !slots.some((slot) => isForSlot(logged, slot)),
	);
	const left = slots.filter(
		(slot) => !input.logged.some((logged) => isForSlot(logged, slot)),
	);
	const done = slots.length - left.length + extras.length;
	if (input.isDone) {
		return {
			rows: loggedRows,
			done: input.logged.length,
			started: 0,
			total: input.logged.length,
			next: null,
		};
	}
	const leftRows: SessionRow[] = left.map((slot, index) =>
		input.draftSlotIds.includes(slot.id)
			? {
					kind: "started",
					slotId: slot.id,
					name: slot.movement.name,
					isNext: index === 0,
				}
			: {
					kind: "todo",
					slotId: slot.id,
					movementId: slot.movement.id,
					name: slot.movement.name,
					dose: slotDoseLine(slot, slot.movement.measure, {
						unilateral: slot.movement.unilateral,
						rest: false,
					}),
					alternatives: slot.alternatives.length,
					isNext: index === 0,
				},
	);
	return {
		rows: [...loggedRows, ...leftRows],
		done,
		started: leftRows.filter((row) => row.kind === "started").length,
		total: slots.length + extras.length,
		next: left[0] ? { slotId: left[0].id, name: left[0].movement.name } : null,
	};
}

/** « 2 sur 5 », « 2 sur 5 · 1 en cours », « 3 exercices » (a free or done session) */
export function progressText(list: SessionList, hasDay: boolean): string {
	if (!hasDay) return `${list.done} exercice${list.done > 1 ? "s" : ""}`;
	const started = list.started > 0 ? ` · ${list.started} en cours` : "";
	return `${list.done} sur ${list.total}${started}`;
}

export type PrimaryAction =
	| { kind: "start" }
	| { kind: "resume"; name: string }
	| { kind: "routine" }
	| { kind: "add" }
	| { kind: "finish" };

/**
 * The one filled button of the session screen: none once the session is done; « Ajouter un exercice »
 * for a session without a day; « Terminer la séance » once every slot is logged; otherwise the guided
 * session (started, or resumed where it stands) or the « Routine express ».
 */
export function primaryAction(input: {
	list: SessionList;
	isDone: boolean;
	hasDay: boolean;
	isQuick: boolean;
	/** A guided session draft exists for this session */
	hasDraft: boolean;
}): PrimaryAction | null {
	if (input.isDone) return null;
	if (!input.hasDay) return { kind: "add" };
	if (!input.list.next) return { kind: "finish" };
	if (input.isQuick) return { kind: "routine" };
	if (input.hasDraft || input.list.done > 0)
		return { kind: "resume", name: input.list.next.name };
	return { kind: "start" };
}
