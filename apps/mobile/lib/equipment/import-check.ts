// Before importing a program (ADR-0013): the exercises each place cannot do with its equipment, with the
// program's own alternatives that place allows, else movements of the library on the same muscle. They
// are suggestions for the user to look at: nothing is replaced on its own. Pure, unit-tested with
// `npm test`.
import { availableAt, type Place } from "./places.ts";

/** A movement as the check reads it; null fields when unknown (a movement the file creates) */
export type CheckMovement = {
	id: string;
	name: string;
	/** null: the shared library */
	owner_id: string | null;
	equipment: string | null;
	primary_muscles: string[];
};

/** A slot of the file, its movements found by name (null: not found, the plan says why) */
export type CheckSlot = {
	program: string;
	day: string;
	movement: CheckMovement | null;
	alternatives: (CheckMovement | null)[];
};

export type SlotGap = {
	program: string;
	day: string;
	movement: string;
	/** What the movement needs, its library key */
	equipment: string;
	/** The program's alternatives possible at the place, in order */
	alternatives: string[];
	/** Library movements on the same muscle possible at the place, when no alternative is */
	suggestions: string[];
};

export type PlaceGaps = { place: string; gaps: SlotGap[] };

const SUGGESTIONS = 3;

/**
 * Library movements that work a primary muscle of the movement and that the place allows: the most
 * muscles in common first, then by name. The movement itself is left out.
 */
export function sameMuscleSuggestions(
	movement: CheckMovement,
	library: CheckMovement[],
	place: Pick<Place, "equipment">,
	count = SUGGESTIONS,
): string[] {
	if (movement.primary_muscles.length === 0) return [];
	return library
		.filter(
			(other) =>
				other.owner_id === null &&
				other.id !== movement.id &&
				availableAt(other.equipment, place),
		)
		.map((other) => ({
			name: other.name,
			shared: other.primary_muscles.filter((m) =>
				movement.primary_muscles.includes(m),
			).length,
		}))
		.filter((other) => other.shared > 0)
		.sort((a, b) => b.shared - a.shared || a.name.localeCompare(b.name, "fr"))
		.slice(0, count)
		.map((other) => other.name);
}

/** For each place, the slots whose movement it cannot do; places without any are left out */
export function equipmentGaps(
	slots: CheckSlot[],
	places: Place[],
	library: CheckMovement[],
): PlaceGaps[] {
	return places
		.map((place) => ({
			place: place.name,
			gaps: slots.flatMap((slot): SlotGap[] => {
				const movement = slot.movement;
				if (!movement || availableAt(movement.equipment, place)) return [];
				const alternatives = slot.alternatives
					.filter(
						(alternative): alternative is CheckMovement =>
							alternative !== null &&
							availableAt(alternative.equipment, place),
					)
					.map((alternative) => alternative.name);
				return [
					{
						program: slot.program,
						day: slot.day,
						movement: movement.name,
						equipment: movement.equipment ?? "",
						alternatives,
						suggestions:
							alternatives.length > 0
								? []
								: sameMuscleSuggestions(movement, library, place),
					},
				];
			}),
		}))
		.filter((entry) => entry.gaps.length > 0);
}

/** What the check reads of a file: its programs and the places it brings */
export type CheckFile = {
	programs?:
		| {
				name: string;
				days?:
					| {
							name: string;
							slots?:
								| { movement: string; alternatives?: { movement: string }[] | null }[]
								| null;
					  }[]
					| null;
		  }[]
		| null;
	places?:
		| {
				name: string;
				equipment?: string[] | null;
				band_levels?: number | null;
				dumbbell_min_kg?: number | null;
				dumbbell_step_kg?: number | null;
		  }[]
		| null;
};

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * The gaps of a file's programs at the account's places and the file's new ones. Names resolve as the
 * import resolves them: the user's own movements, then the library by name, then by alias. A movement
 * the file creates has no equipment: possible anywhere.
 */
export function fileEquipmentGaps(
	file: CheckFile,
	movements: (CheckMovement & { aliases?: string[] | null })[],
	places: Place[],
): PlaceGaps[] {
	const own = new Map<string, CheckMovement>();
	const library = new Map<string, CheckMovement>();
	const aliases = new Map<string, CheckMovement>();
	for (const movement of movements) {
		const target = movement.owner_id === null ? library : own;
		if (!target.has(nameKey(movement.name)))
			target.set(nameKey(movement.name), movement);
		if (movement.owner_id === null)
			for (const alias of movement.aliases ?? [])
				if (!aliases.has(nameKey(alias))) aliases.set(nameKey(alias), movement);
	}
	const found = (name: string) =>
		own.get(nameKey(name)) ??
		library.get(nameKey(name)) ??
		aliases.get(nameKey(name)) ??
		null;
	const slots: CheckSlot[] = (file.programs ?? []).flatMap((program) =>
		(program.days ?? []).flatMap((day) =>
			(day.slots ?? []).map((slot) => ({
				program: program.name,
				day: day.name,
				movement: found(slot.movement),
				alternatives: (slot.alternatives ?? []).map((a) => found(a.movement)),
			})),
		),
	);
	const known = new Set(places.map((place) => nameKey(place.name)));
	const all: Place[] = [
		...places,
		...(file.places ?? [])
			.filter((place) => !known.has(nameKey(place.name)))
			.map((place, i) => ({
				id: `file-${i}`,
				name: place.name.trim(),
				equipment: place.equipment ?? [],
				band_levels: place.band_levels ?? null,
				dumbbell_min_kg: place.dumbbell_min_kg ?? null,
				dumbbell_step_kg: place.dumbbell_step_kg ?? null,
			})),
	];
	return equipmentGaps(slots, all, movements);
}
