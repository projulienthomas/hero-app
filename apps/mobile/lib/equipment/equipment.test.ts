import assert from "node:assert/strict";
import { test } from "node:test";

import type { SetTarget } from "../progression/engine.ts";
import {
	equipmentGaps,
	fileEquipmentGaps,
	sameMuscleSuggestions,
	type CheckMovement,
} from "./import-check.ts";
import { fitTargets } from "./loads.ts";
import {
	availableAt,
	bandLevel,
	equipmentLine,
	nearestDumbbell,
	placeProblems,
	type Place,
} from "./places.ts";
import {
	blockedSlots,
	presetPlace,
	resolveDay,
	resolveSlot,
	swapsOf,
	variantBadge,
	type ResolveSlot,
} from "./resolve.ts";
import {
	doseForm,
	readDoseForm,
	slotAsVariant,
	slotWithVariantDose,
	variantPrescriptions,
} from "./variant.ts";

const home: Place = {
	id: "place-home",
	name: "Maison",
	equipment: ["bands", "dumbbell"],
	band_levels: 5,
	dumbbell_min_kg: 2,
	dumbbell_step_kg: 2,
};
const office: Place = {
	id: "place-office",
	name: "Bureau",
	equipment: [],
	band_levels: null,
	dumbbell_min_kg: null,
	dumbbell_step_kg: null,
};

const movement = (id: string, equipment: string | null) => ({
	id,
	name: `Exercice ${id}`,
	equipment,
});

// A slot on a cable, with an alternative on bands then one with the body only
const slot: ResolveSlot = {
	id: "slot-1",
	movement: movement("A", "cable"),
	alternatives: [
		{ position: 2, movement: movement("C", "body only") },
		{ position: 1, movement: movement("B", "bands") },
	],
};

test("a movement without equipment or with the body only is possible anywhere", () => {
	assert.equal(availableAt(null, office), true);
	assert.equal(availableAt("body only", office), true);
	assert.equal(availableAt("bands", office), false);
	assert.equal(availableAt("bands", home), true);
});

test("the slot's own movement first, then the alternatives by position", () => {
	const gym = { ...office, equipment: ["cable"] };
	assert.deepEqual(resolveSlot(slot, gym), {
		slotId: "slot-1",
		movementId: "A",
		isVariant: false,
		possible: ["A", "C"],
	});
	assert.deepEqual(resolveSlot(slot, home), {
		slotId: "slot-1",
		movementId: "B",
		isVariant: true,
		possible: ["B", "C"],
	});
	assert.equal(resolveSlot(slot, office).movementId, "C");
});

test("without a place, the slot's own movement", () => {
	assert.deepEqual(resolveSlot(slot, null), {
		slotId: "slot-1",
		movementId: "A",
		isVariant: false,
		possible: ["A", "B", "C"],
	});
});

test("a slot nothing of which is possible is said, never replaced", () => {
	const only: ResolveSlot = {
		id: "slot-2",
		movement: movement("D", "barbell"),
		alternatives: [{ position: 1, movement: movement("E", "machine") }],
	};
	const choices = resolveDay([slot, only], office);
	assert.equal(choices[1].movementId, null);
	assert.equal(choices[1].isVariant, false);
	assert.deepEqual(blockedSlots([slot, only], choices), ["Exercice D"]);
	assert.deepEqual(swapsOf(choices), { "slot-1": "C" });
});

test("the badge and the place offered first", () => {
	assert.equal(variantBadge("Maison"), "variante Maison");
	assert.equal(presetPlace([home, office], "place-office"), office);
	assert.equal(presetPlace([home, office], "gone"), home);
	assert.equal(presetPlace([], null), null);
});

test("the closest dumbbell, a tie going to the lighter one", () => {
	assert.equal(nearestDumbbell(10, home), 10);
	assert.equal(nearestDumbbell(11, home), 10);
	assert.equal(nearestDumbbell(11.5, home), 12);
	assert.equal(nearestDumbbell(1, home), 2);
	assert.equal(nearestDumbbell(null, home), null);
	assert.equal(nearestDumbbell(7, office), null);
	const fine = { dumbbell_min_kg: 1.25, dumbbell_step_kg: 1.25 };
	assert.equal(nearestDumbbell(5, fine), 5);
	assert.equal(nearestDumbbell(6.3, fine), 6.25);
	// Only the lightest: every load is that one
	assert.equal(nearestDumbbell(8, { dumbbell_min_kg: 4, dumbbell_step_kg: null }), 4);
});

test("bands move one level at a time, within the place's levels", () => {
	assert.equal(bandLevel(5.5, 3, 5), 4);
	assert.equal(bandLevel(2.7, 3, 5), 2);
	assert.equal(bandLevel(3, 3, 5), 3);
	assert.equal(bandLevel(7.5, 5, 5), 5);
	assert.equal(bandLevel(0.5, 1, 5), 1);
	assert.equal(bandLevel(null, 3, 5), 3);
	assert.equal(bandLevel(2, null, 5), 2);
	assert.equal(bandLevel(9, null, 5), 5);
	assert.equal(bandLevel(null, null, 5), null);
});

const target = (weight: number | null, reason: SetTarget["reason"] = "increase"): SetTarget => ({
	position: 1,
	weight,
	repMin: 8,
	repMax: 12,
	reason,
});

test("targets fit the place: dumbbells rounded, band levels, a variant's start load", () => {
	assert.deepEqual(
		fitTargets({ targets: [target(11.25)], equipment: "dumbbell", place: home, lastWeights: [10] }),
		[target(12)],
	);
	assert.deepEqual(
		fitTargets({ targets: [target(5.5)], equipment: "bands", place: home, lastWeights: [3] }),
		[target(4)],
	);
	// Without a place: the engine's target, untouched
	const untouched = [target(11.25)];
	assert.equal(
		fitTargets({ targets: untouched, equipment: "dumbbell", place: null, lastWeights: [] })[0],
		untouched[0],
	);
	// A barbell is not rounded to dumbbells
	assert.deepEqual(
		fitTargets({ targets: [target(41.25)], equipment: "barbell", place: home, lastWeights: [] }),
		[target(41.25)],
	);
	assert.deepEqual(
		fitTargets({
			targets: [target(null, "calibration")],
			equipment: "bands",
			place: home,
			lastWeights: [],
			startLoad: 2,
		}),
		[target(2, "calibration")],
	);
});

type Prescription = {
	position: number;
	rep_min: number | null;
	rep_max: number | null;
	hold_seconds: number | null;
	load_rule: "none" | "same" | "percent" | "step";
	load_value: number | null;
	label: string | null;
	distance_m: number | null;
};

const prescription = (position: number, overrides: Partial<Prescription> = {}): Prescription => ({
	position,
	rep_min: 8,
	rep_max: 12,
	hold_seconds: null,
	load_rule: position === 1 ? "none" : "same",
	load_value: null,
	label: null,
	distance_m: null,
	...overrides,
});

test("a variant's dose replaces what it says, the slot's dose the rest", () => {
	const slotSets = [prescription(1), prescription(2, { load_rule: "percent", load_value: -10 })];
	assert.equal(variantPrescriptions(slotSets, {}, prescription(1)), slotSets);
	assert.deepEqual(
		variantPrescriptions(slotSets, { set_count: 3, rep_min: 15, rep_max: 20 }, prescription(1)),
		[
			prescription(1, { rep_min: 15, rep_max: 20 }),
			prescription(2, { rep_min: 15, rep_max: 20, load_rule: "percent", load_value: -10 }),
			prescription(3, { rep_min: 15, rep_max: 20, load_rule: "same", load_value: null }),
		],
	);
	assert.deepEqual(
		variantPrescriptions(slotSets, { set_count: 1, hold_seconds: 5 }, prescription(1)),
		[prescription(1, { hold_seconds: 5 })],
	);
	// One bound gives both; a label of the slot gives way to the variant's range
	assert.deepEqual(
		variantPrescriptions([prescription(1, { label: "max" })], { rep_min: 30 }, prescription(1)),
		[prescription(1, { rep_min: 30, rep_max: 30 })],
	);
	// A slot without prescriptions starts from the template
	assert.deepEqual(variantPrescriptions([], { set_count: 2 }, prescription(1)), [
		prescription(1),
		prescription(2, { load_rule: "same" }),
	]);
});

test("the slot takes the dose of the variant done, and only that one", () => {
	const doseSlot = {
		id: "slot-1",
		set_prescriptions: [prescription(1)],
		alternatives: [
			{ movement: { id: "B" }, set_count: 2, rep_min: 20, rep_max: 20 },
			{ movement: { id: "C" } },
		],
	};
	assert.equal(slotWithVariantDose(doseSlot, null, prescription(1)), doseSlot);
	assert.equal(slotWithVariantDose(doseSlot, "C", prescription(1)), doseSlot);
	assert.equal(
		slotWithVariantDose(doseSlot, "B", prescription(1)).set_prescriptions.length,
		2,
	);
});

test("the routine reads a slot as its variant: the variant's movement and dose, the slot's id", () => {
	const main = { id: "A", name: "Exercice A" };
	const variant = { id: "B", name: "Exercice B" };
	const routineSlot = {
		id: "slot-1",
		movement_id: "A",
		movement: main,
		set_prescriptions: [prescription(1), prescription(2)],
		alternatives: [{ movement: variant, set_count: 1, hold_seconds: 10 }],
	};
	assert.equal(slotAsVariant(routineSlot, "A", prescription(1)), routineSlot);
	assert.equal(slotAsVariant(routineSlot, undefined, prescription(1)), routineSlot);
	const done = slotAsVariant(routineSlot, "B", prescription(1));
	assert.equal(done.id, "slot-1");
	assert.equal(done.movement_id, "B");
	assert.equal(done.movement, variant);
	assert.deepEqual(done.set_prescriptions, [prescription(1, { hold_seconds: 10 })]);
});

test("a place form: a name of its own, numbers in range", () => {
	const draft = {
		name: " Maison ",
		equipment: [],
		bandLevels: null,
		dumbbellMinKg: null,
		dumbbellStepKg: null,
	};
	assert.deepEqual(placeProblems(draft, ["Salle"]), {});
	assert.ok(placeProblems(draft, ["maison"]).name);
	assert.ok(placeProblems({ ...draft, name: "  " }, []).name);
	assert.ok(placeProblems({ ...draft, bandLevels: 2.5 }, []).bandLevels);
	assert.ok(placeProblems({ ...draft, dumbbellMinKg: 0 }, []).dumbbellMinKg);
	assert.ok(placeProblems({ ...draft, dumbbellStepKg: 60 }, []).dumbbellStepKg);
	assert.ok(placeProblems({ ...draft, dumbbellMinKg: Number.NaN }, []).dumbbellMinKg);
	assert.equal(equipmentLine(home), "Haltères · Élastiques");
	assert.equal(equipmentLine(office), "Poids du corps seulement");
});

const library = (id: string, equipment: string | null, muscles: string[]): CheckMovement => ({
	id,
	name: `Exercice ${id}`,
	owner_id: null,
	equipment,
	primary_muscles: muscles,
});

test("an import lists, by place, the exercises it cannot do and what could stand in", () => {
	const row = library("A", "barbell", ["chest", "triceps"]);
	const bandAlternative = library("B", "bands", ["chest"]);
	const movements = [
		row,
		bandAlternative,
		library("C", "body only", ["chest", "triceps"]),
		library("D", "dumbbell", ["chest"]),
		library("E", "body only", ["quadriceps"]),
		{ ...library("F", null, ["chest"]), owner_id: "user" },
	];
	const gaps = equipmentGaps(
		[
			{ program: "Programme A", day: "Jour 1", movement: row, alternatives: [bandAlternative] },
			{ program: "Programme A", day: "Jour 1", movement: library("G", "body only", []), alternatives: [] },
			{ program: "Programme A", day: "Jour 2", movement: null, alternatives: [] },
		],
		[home, office, { ...office, id: "gym", name: "Salle", equipment: ["barbell"] }],
		movements,
	);
	assert.deepEqual(gaps, [
		{
			place: "Maison",
			gaps: [
				{
					program: "Programme A",
					day: "Jour 1",
					movement: "Exercice A",
					equipment: "barbell",
					alternatives: ["Exercice B"],
					suggestions: [],
				},
			],
		},
		{
			place: "Bureau",
			gaps: [
				{
					program: "Programme A",
					day: "Jour 1",
					movement: "Exercice A",
					equipment: "barbell",
					alternatives: [],
					// Two muscles in common first; the user's own movement is not the library's
					suggestions: ["Exercice C"],
				},
			],
		},
	]);
	assert.deepEqual(sameMuscleSuggestions(row, movements, home), [
		"Exercice C",
		"Exercice B",
		"Exercice D",
	]);
});

test("a file's programs are checked with names resolved as the import does, at the account's and the file's places", () => {
	const movements = [
		{ ...library("A", "barbell", ["chest"]), aliases: ["Alias A"] },
		library("B", "body only", ["chest"]),
		{ id: "own", name: "Exercice A", owner_id: "user", equipment: "bands", primary_muscles: ["chest"] },
	];
	const gaps = fileEquipmentGaps(
		{
			programs: [
				{
					name: "Programme A",
					days: [
						{
							name: "Jour 1",
							slots: [
								// The user's own « Exercice A » (bands) wins over the library's
								{ movement: "exercice a" },
								{ movement: "Alias A", alternatives: [{ movement: "Exercice B" }] },
								{ movement: "Créé par le fichier" },
							],
						},
					],
				},
			],
			places: [{ name: "Lieu C", equipment: ["bands"] }, { name: "maison" }],
		},
		movements,
		[home, office],
	);
	assert.deepEqual(
		gaps.map((entry) => [entry.place, entry.gaps.map((gap) => [gap.movement, gap.alternatives])]),
		[
			["Maison", [["Exercice A", ["Exercice B"]]]],
			["Bureau", [["Exercice A", []], ["Exercice A", ["Exercice B"]]]],
			["Lieu C", [["Exercice A", ["Exercice B"]]]],
		],
	);
});

test("a variant's dose form: empty fields take the slot's dose, wrong values are said", () => {
	const empty = doseForm({});
	assert.deepEqual(readDoseForm(empty), {
		dose: { label: null, set_count: null, rep_min: null, rep_max: null, hold_seconds: null, load_kg: null },
		problem: null,
	});
	assert.deepEqual(readDoseForm({ ...empty, label: " Version A ", setCount: "2", repMin: "15", repMax: "20", load: "2,5" }).dose, {
		label: "Version A",
		set_count: 2,
		rep_min: 15,
		rep_max: 20,
		hold_seconds: null,
		load_kg: 2.5,
	});
	assert.ok(readDoseForm({ ...empty, setCount: "0" }).problem);
	assert.ok(readDoseForm({ ...empty, repMin: "20", repMax: "10" }).problem);
	assert.ok(readDoseForm({ ...empty, hold: "1,5" }).problem);
	assert.ok(readDoseForm({ ...empty, load: "abc" }).problem);
	assert.deepEqual(doseForm({ set_count: 3, load_kg: 2.5 }).load, "2,5");
});
