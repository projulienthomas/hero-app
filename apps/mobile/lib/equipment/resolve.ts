// « Où es-tu ? » (ADR-0012): for each slot of a day, the movement the place allows: the slot's own, else
// its first alternative (by position) whose equipment is there. Nothing is chosen for the user beyond
// what their program lists: a slot without any possible movement is said, never replaced. Pure,
// unit-tested with `npm test`.
import { availableAt, type Place } from "./places.ts";

/** What the resolution reads of a movement */
export type ResolveMovement = {
	id: string;
	name: string;
	equipment: string | null;
};

/** What the resolution reads of a slot (a program's slot fits) */
export type ResolveSlot = {
	id: string;
	movement: ResolveMovement;
	alternatives: { position: number; movement: ResolveMovement }[];
};

export type SlotChoice = {
	slotId: string;
	/** The movement to do; null when nothing the slot lists is possible at the place */
	movementId: string | null;
	/** An alternative stands in for the slot's own movement */
	isVariant: boolean;
	/** Every movement of the slot possible at the place, its own first then by position */
	possible: string[];
};

/** The slot's own movement, then its alternatives by position */
export function slotOptions(slot: ResolveSlot): ResolveMovement[] {
	return [
		slot.movement,
		...[...slot.alternatives]
			.sort((a, b) => a.position - b.position)
			.map((alternative) => alternative.movement),
	];
}

/** The movement of the slot at the place; without a place, the slot's own */
export function resolveSlot(
	slot: ResolveSlot,
	place: Pick<Place, "equipment"> | null,
): SlotChoice {
	const options = slotOptions(slot);
	const possible = options
		.filter((movement) => !place || availableAt(movement.equipment, place))
		.map((movement) => movement.id);
	const movementId = possible[0] ?? null;
	return {
		slotId: slot.id,
		movementId,
		isVariant: movementId !== null && movementId !== slot.movement.id,
		possible,
	};
}

export function resolveDay(
	slots: ResolveSlot[],
	place: Pick<Place, "equipment"> | null,
): SlotChoice[] {
	return slots.map((slot) => resolveSlot(slot, place));
}

/** The alternatives to do instead of each slot's movement: what the guided session keeps as swaps */
export function swapsOf(choices: SlotChoice[]): Record<string, string> {
	return Object.fromEntries(
		choices
			.filter((choice) => choice.isVariant && choice.movementId)
			.map((choice) => [choice.slotId, choice.movementId as string]),
	);
}

/** The slots no movement of which is possible at the place, by name, for the warning before starting */
export function blockedSlots(
	slots: ResolveSlot[],
	choices: SlotChoice[],
): string[] {
	return choices
		.filter((choice) => choice.movementId === null)
		.map(
			(choice) =>
				slots.find((slot) => slot.id === choice.slotId)?.movement.name ?? "",
		);
}

/** The badge of a movement chosen by the place */
export function variantBadge(placeName: string) {
	return `variante ${placeName}`;
}

/** The place to offer first: the last one used if it still exists, else the first one */
export function presetPlace<P extends { id: string }>(
	places: P[],
	lastPlaceId: string | null,
): P | null {
	return places.find((place) => place.id === lastPlaceId) ?? places[0] ?? null;
}
