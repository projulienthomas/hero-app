import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildExport } from "../journal/export.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { CriterionDraft, PathwayDocument } from "./document.ts";
import {
	checkImport,
	errorText,
	formatPath,
	parseImport,
	type ImportDocument,
} from "./import.ts";
import {
	planImport,
	type ExistingPathway,
	type ExistingSlot,
	type ImportContext,
	type ImportStep,
	type PlanResult,
	type SlotPlan,
} from "./import-plan.ts";
import type { Criterion } from "./model.ts";
import { exportPathways, type PathwayForExport } from "./transfer.ts";

// The neutral example of the documentation: it must stay a valid file
const EXAMPLE = readFileSync(
	new URL("../../../../docs/import-example.json", import.meta.url),
	"utf8",
);

const TODAY = "2026-12-05";
const NOW = "2026-12-05T10:00:00.000Z";

function ids() {
	let n = 0;
	return () => `id-${(n += 1)}`;
}

function emptyContext(): ImportContext {
	return {
		userId: "user-1",
		indicators: [],
		movements: [
			{
				id: "lib-1",
				name: "Mouvement de bibliothèque",
				aliases: ["Alias 1"],
				owner_id: null,
			},
			{
				id: "own-1",
				name: "Mouvement de bibliothèque",
				aliases: [],
				owner_id: "user-1",
			},
			{
				id: "lib-2",
				name: "Autre mouvement",
				aliases: ["Alias 2"],
				owner_id: null,
			},
		],
		programs: [],
		pathways: [],
	};
}

function parsed(text: string): ImportDocument {
	const result = parseImport(text);
	if (!result.ok) assert.fail(result.errors.map(errorText).join("\n"));
	return result.document;
}

function planned(result: PlanResult) {
	if (!result.ok) assert.fail(result.errors.map(errorText).join("\n"));
	return result;
}

// A small stand-in for the database: applies the steps of a plan to a context, as the writes would
function apply(ctx: ImportContext, steps: ImportStep[]): ImportContext {
	const next: ImportContext = structuredClone(ctx);
	for (const step of steps) {
		switch (step.kind) {
			case "indicator":
				next.indicators.push({ ...step.row } as Indicator);
				break;
			case "indicator_help":
				for (const indicator of next.indicators) {
					if (indicator.id === step.id && indicator.help == null) {
						indicator.help = step.help;
					}
				}
				break;
			case "movement":
				next.movements.push({
					id: step.row.id,
					name: step.row.name,
					aliases: [],
					owner_id: step.row.owner_id,
				});
				break;
			case "program":
				next.programs.push({
					id: step.row.id,
					name: step.row.name,
					created_at: `2026-12-05T10:00:0${next.programs.length}Z`,
					program_days: [],
				});
				break;
			case "day": {
				const program = next.programs.find((p) => p.id === step.row.program_id);
				program?.program_days.push({ ...step.row, slots: [{ count: 0 }] });
				break;
			}
			case "cadence":
				for (const program of next.programs) {
					for (const day of program.program_days) {
						if (day.id === step.dayId) {
							day.cadence = step.cadence;
							day.cadence_count = step.cadence_count;
							day.min_gap_hours = step.min_gap_hours;
						}
					}
				}
				break;
			case "slots":
				for (const program of next.programs) {
					for (const day of program.program_days) {
						if (day.id === step.dayId)
							day.slots = [{ count: step.slots.length }];
					}
				}
				break;
			case "pathway": {
				const saved = savedPathway(step.id, step.document, next.pathways);
				if (step.archived) saved.archived_at = NOW;
				const confirmed = new Map(
					step.confirmations.map((c) => [c.criterionId, c.confirmedOn]),
				);
				for (const criterion of saved.criteria) {
					criterion.confirmed_on =
						confirmed.get(criterion.id) ?? criterion.confirmed_on;
				}
				next.pathways = [
					...next.pathways.filter((p) => p.id !== step.id),
					saved,
				];
				break;
			}
			case "pathway_reminders":
				for (const row of step.rows) {
					const pathway = next.pathways.find((p) => p.id === row.pathway_id);
					if (pathway) pathway.reminders = [...(pathway.reminders ?? []), row];
				}
				break;
			case "history": {
				const pathway = next.pathways.find((p) => p.id === step.pathwayId);
				const stages = pathway?.stages ?? [];
				for (const [i, transition] of step.transitions.entries()) {
					pathway?.transitions.push({
						...transition,
						id: `${step.pathwayId}-t${i}`,
						to_stage_name:
							stages.find((s) => s.id === transition.to_stage_id)?.name ?? null,
						created_at: `2026-12-05T10:00:${String(i).padStart(2, "0")}Z`,
					});
				}
				break;
			}
		}
	}
	return next;
}

type FakePathway = ExistingPathway & PathwayForExport;

// What save_pathway leaves in the tables for a document: positions by order, criteria with their stage
function savedPathway(
	id: string,
	document: PathwayDocument,
	pathways: ExistingPathway[],
): FakePathway {
	const before = pathways.find((p) => p.id === id) as FakePathway | undefined;
	const row = (
		c: CriterionDraft,
		stageId: string | null,
		position: number,
	): Criterion => ({
		...c,
		stage_id: stageId,
		position,
		// save_pathway keeps a confirmation only for the same manual criterion with the same words
		confirmed_on:
			before?.criteria.find(
				(old) =>
					old.id === c.id && old.kind === "manual" && old.label === c.label,
			)?.confirmed_on ?? null,
	});
	return {
		id,
		name: document.name,
		note: document.note,
		position: before?.position ?? pathways.length,
		archived_at: before?.archived_at ?? null,
		baseline_from: document.baseline_from,
		baseline_to: document.baseline_to,
		stages: document.stages.map((stage, i) => ({
			id: stage.id,
			position: i + 1,
			name: stage.name,
			expected_days: stage.expected_days,
			note: stage.note,
			day_ids: [...stage.program_day_ids].reverse(),
		})),
		groups: document.stages.flatMap((stage) =>
			stage.groups.map((group, i) => ({
				...group,
				stage_id: stage.id,
				position: i + 1,
			})),
		),
		criteria: [
			...document.stages.flatMap((stage) =>
				stage.criteria.map((c, i) => row(c, stage.id, i + 1)),
			),
			...document.watch.map((c, i) => row(c, null, i + 1)),
		],
		transitions: before?.transitions ?? [],
		reminders: before?.reminders ?? [],
	} as FakePathway;
}

// Paths and messages ------------------------------------------------------------------------------

test("a path reads as in the file", () => {
	assert.equal(
		formatPath(["pathways", 0, "stages", 2, "criteria", 1]),
		"pathways[0].stages[2].criteria[1]",
	);
	assert.equal(formatPath([]), "");
	assert.equal(
		errorText({ path: "", message: "Fichier vide." }),
		"Fichier vide.",
	);
	assert.equal(
		errorText({ path: "indicators[0]", message: "valeur obligatoire" }),
		"indicators[0] : valeur obligatoire",
	);
});

test("the example of the documentation is a valid file", () => {
	const doc = parsed(EXAMPLE);
	assert.equal(doc.pathways?.length, 2);
	assert.equal(doc.indicators?.length, 5);
});

test("a text that is not JSON says so", () => {
	const result = parseImport("{ pas du json");
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.equal(result.errors[0].path, "");
		assert.match(
			result.errors[0].message,
			/^Le texte n’est pas un JSON valide/,
		);
	}
});

test("an empty text says the file is empty", () => {
	for (const text of ["", "  \n", "\ufeff"]) {
		const result = parseImport(text);
		assert.deepEqual(result.ok ? null : result.errors, [
			{ path: "", message: "Le fichier est vide." },
		]);
	}
});

test("shape errors carry their path, in French", () => {
	const doc = JSON.parse(EXAMPLE);
	doc.version = 5;
	doc.pathways[0].stages[0].criteria[0].window_days = 0;
	doc.pathways[0].stages[1].criteria[0].min_met = 4;
	doc.pathways[0].stages[2].criteria[0].kind = "autre";
	doc.pathways[0].stages[0].extra = true;
	// Checked once the pathway's own fields are right: on the second pathway
	doc.pathways[1].history = [
		{ kind: "start", stage: "Étape 1", effective_on: "2026-10-10" },
		{ kind: "advance", stage: "Étape 2", effective_on: "2026-10-01" },
	];
	doc.indicators[1].type = "texte";
	doc.programs[0].days[0].cadence.count = 20;
	delete doc.movements[0].name;
	doc.pathways[1].stages[1].name = "étape 1 ";
	const result = checkImport(doc);
	assert.equal(result.ok, false);
	if (result.ok) return;
	const lines = result.errors.map(errorText).sort();
	assert.deepEqual(lines, [
		"indicators[1].type : valeur « texte » inconnue ; valeurs permises : scale, number, yes_no, choice",
		"movements[0].name : valeur obligatoire",
		"pathways[0].stages[0] : clé inconnue : « extra »",
		"pathways[0].stages[0].criteria[0].window_days : doit être supérieur ou égal à 1",
		"pathways[0].stages[1].criteria[0].min_met : le groupe demande 4 critères remplis mais n’en contient que 3",
		"pathways[0].stages[2].criteria[0].kind : « kind » doit valoir indicator, sessions, min_days, manual, performance, episode, group",
		"pathways[1].history[1].effective_on : les passages sont dans l’ordre où ils ont eu lieu : ce jour précède le passage d’avant",
		"pathways[1].stages[1].name : L’étape « étape 1 » apparaît deux fois",
		"programs[0].days[0].cadence.count : « count » va de 1 à 12 séances par jour",
		"version : doit valoir 1, 2, 3 ou 4",
	]);
});

test("an indicator is checked as the form checks it", () => {
	const result = checkImport({
		format: "hero-app.pathway",
		version: 1,
		indicators: [
			{ name: "Indicateur A", type: "scale", min: 0, max: 30 },
			{ name: "Indicateur B", type: "choice", choices: ["Seul"] },
		],
	});
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.deepEqual(result.errors.map(errorText), [
			"indicators[0] : Une note couvre au plus 21 valeurs. Pour une plage plus large, choisis « Nombre ».",
			"indicators[1].choices : Propose au moins deux choix.",
		]);
	}
});

test("an indicator's choices are trimmed and the empty ones dropped; a duplicate is refused", () => {
	const doc = {
		format: "hero-app.pathway",
		version: 1,
		indicators: [
			{
				name: "Indicateur A",
				type: "choice",
				choices: [" Un ", "", "  ", "Deux"],
			},
		],
	};
	const result = checkImport(doc);
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.deepEqual(result.document.indicators?.[0].choices, ["Un", "Deux"]);
	}
	const blankOnly = checkImport({
		...doc,
		indicators: [
			{ name: "Indicateur A", type: "choice", choices: ["Un", " "] },
		],
	});
	assert.equal(blankOnly.ok, false);
	if (!blankOnly.ok) {
		assert.deepEqual(blankOnly.errors.map(errorText), [
			"indicators[0].choices : Propose au moins deux choix.",
		]);
	}
	const twice = checkImport({
		...doc,
		indicators: [
			{ name: "Indicateur A", type: "choice", choices: ["Un", "un ", "Deux"] },
		],
	});
	assert.equal(twice.ok, false);
	if (!twice.ok) {
		assert.deepEqual(twice.errors.map(errorText), [
			"indicators[0].choices : Deux choix portent le même nom.",
		]);
	}
});

test("a watch rule needs its action, a duration cannot be one", () => {
	const result = checkImport({
		format: "hero-app.pathway",
		version: 1,
		pathways: [
			{
				name: "Parcours exemple",
				stages: [
					{
						name: "Étape 1",
						watch: [
							{ kind: "manual", label: "Phrase." },
							{ kind: "min_days", count_min: 3, action: "alert" },
						],
					},
				],
			},
		],
	});
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.deepEqual(result.errors.map(errorText), [
			"pathways[0].stages[0].watch[0].action : valeur obligatoire",
			"pathways[0].stages[0].watch[1].kind : « kind » doit valoir indicator, sessions, episode, manual",
		]);
	}
});

// Planning ----------------------------------------------------------------------------------------

test("an empty account gets everything, in order, with the names resolved", () => {
	const plan = planned(
		planImport(parsed(EXAMPLE), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	assert.deepEqual(
		plan.steps.map((step) => step.kind),
		[
			"indicator",
			"indicator",
			"indicator",
			"indicator",
			"indicator",
			"movement",
			"movement",
			"movement",
			"program",
			"day",
			"slots",
			"day",
			"slots",
			"day",
			"pathway",
			"pathway_reminders",
			"history",
			"pathway",
		],
	);
	assert.deepEqual(plan.summary, {
		indicators: {
			created: [
				"Indicateur A",
				"Indicateur B",
				"Indicateur C",
				"Indicateur D",
				"Indicateur E",
			],
			existing: [],
		},
		movements: {
			created: ["Mouvement A", "Mouvement B", "Mouvement C"],
			reused: 0,
		},
		programs: { created: ["Routine A"], existing: [] },
		days: { created: 3, cadences: 0, slots: 2 },
		pathways: {
			created: ["Parcours exemple", "Piste exemple"],
			updated: [],
			unchanged: [],
		},
		transitions: 2,
		reminders: 2,
		// A file written for the import has no journal, settings or sessions
		movementSettings: { created: 0, existing: 0 },
		journal: {
			written: 0,
			replaced: 0,
			unchanged: 0,
			kept: 0,
			conflicts: 0,
			rejected: [],
		},
		sessions: { created: 0, completed: 0, existing: 0, exercises: 0 },
		plans: { created: [], existing: [] },
		goals: 0,
	});
	assert.deepEqual(plan.warnings, []);

	const day2 = plan.steps.find(
		(step) => step.kind === "day" && step.row.name === "Jour 2",
	);
	assert.deepEqual(day2?.kind === "day" && day2.row, {
		id: "id-11",
		program_id: "id-9",
		name: "Jour 2",
		position: 2,
		cadence: "per_week",
		cadence_count: 3,
		min_gap_hours: 48,
	});
	const slots = plan.steps.filter((step) => step.kind === "slots");
	const superset = slots[1].kind === "slots" ? slots[1].slots : [];
	assert.deepEqual(
		superset.map((slot) => [slot.movement_id, slot.superset_group]),
		[
			["id-7", 1],
			["id-8", 1],
		],
	);
	assert.deepEqual(superset[0].alternatives, [
		{ movement_id: "id-8", reason: "equipment" },
	]);
	// The first set never has a load rule relative to a previous one
	assert.deepEqual(
		superset[0].sets.map((set) => [set.load_rule, set.load_value]),
		[
			["none", null],
			["percent", -10],
		],
	);
	assert.equal(superset[1].settings.finisher_kind, "mini_sets");

	const pathway = plan.steps.find((step) => step.kind === "pathway");
	if (pathway?.kind !== "pathway") return assert.fail("no pathway step");
	const [stage1, stage2] = pathway.document.stages;
	assert.equal(stage1.criteria.filter((c) => c.role === "advance").length, 4);
	assert.equal(stage1.criteria.filter((c) => c.role === "watch").length, 1);
	assert.equal(stage2.groups.length, 1);
	assert.equal(stage2.groups[0].min_met, 2);
	assert.equal(
		stage2.criteria.filter((c) => c.group_id === stage2.groups[0].id).length,
		3,
	);
	assert.equal(pathway.document.watch.length, 2);
	assert.deepEqual(stage1.program_day_ids, ["id-10"]);
	const indicatorA = plan.steps.find(
		(step) => step.kind === "indicator" && step.row.name === "Indicateur A",
	);
	assert.equal(
		stage1.criteria[0].indicator_id,
		indicatorA?.kind === "indicator" && indicatorA.row.id,
	);

	// The end of the import offers the new program and the pathway created without a history
	const track = plan.steps.filter((step) => step.kind === "pathway")[1];
	assert.deepEqual(plan.followUp, {
		programs: [{ id: "id-9", name: "Routine A" }],
		pathways: [
			{ id: track?.kind === "pathway" ? track.id : "", name: "Piste exemple" },
		],
	});

	const history = plan.steps.find((step) => step.kind === "history");
	assert.deepEqual(
		history?.kind === "history" &&
			history.transitions.map((t) => [
				t.kind,
				t.from_stage_id,
				t.to_stage_id,
				t.effective_on,
			]),
		[
			["start", null, stage1.id, "2026-10-15"],
			["advance", stage1.id, stage2.id, "2026-11-05"],
		],
	);
});

test("a program archived in the file is created archived and not offered; an existing one is left as it is", () => {
	const file = (archived: boolean) =>
		JSON.stringify({
			format: "hero-app.export",
			version: 1,
			programs: [
				{
					name: "Programme A",
					archived,
					days: [{ name: "Jour 1" }],
				},
				{ name: "Programme B", active: true, days: [{ name: "Jour 1" }] },
			],
			pathways: [
				{ name: "Parcours A", archived: true, stages: [] },
				{
					name: "Parcours B",
					stages: [{ name: "Étape 1" }],
					history: [{ kind: "start", stage: "Étape 1", effective_on: TODAY }],
				},
			],
		});
	const plan = planned(
		planImport(parsed(file(true)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	const rows = plan.steps.flatMap((step) =>
		step.kind === "program" ? [[step.row.name, step.row.archived_at]] : [],
	);
	assert.deepEqual(rows, [
		["Programme A", NOW],
		["Programme B", null],
	]);
	// `active` never changes the active program; only the current program is offered, no pathway: one
	// is archived, the other already started by its history
	assert.deepEqual(
		plan.followUp.programs.map((program) => program.name),
		["Programme B"],
	);
	assert.deepEqual(plan.followUp.pathways, []);
	// The summary keeps its shape
	assert.deepEqual(plan.summary.programs, {
		created: ["Programme A", "Programme B"],
		existing: [],
	});

	// Already in the account (archived or not): never changed, never offered
	const after = apply(emptyContext(), plan.steps);
	const again = planned(
		planImport(parsed(file(false)), after, {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	assert.equal(
		again.steps.some((step) => step.kind === "program"),
		false,
	);
	assert.deepEqual(again.followUp, { programs: [], pathways: [] });
});

test("planning the same file again plans nothing", () => {
	const doc = parsed(EXAMPLE);
	const first = planned(
		planImport(doc, emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	const after = apply(emptyContext(), first.steps);
	const second = planned(
		planImport(doc, after, {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	assert.deepEqual(second.steps, []);
	// Nothing created: nothing to follow
	assert.deepEqual(second.followUp, { programs: [], pathways: [] });
	assert.deepEqual(second.summary.pathways, {
		created: [],
		updated: [],
		unchanged: ["Parcours exemple", "Piste exemple"],
	});
	assert.equal(second.summary.movements.reused, 3);
	// The days and the history are those of the file: nothing to warn about
	assert.deepEqual(second.warnings, []);
});

test("an import cut short is completed by the same file", () => {
	const doc = parsed(EXAMPLE);
	const first = planned(
		planImport(doc, emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	// The run stopped after the first day: its exercises and everything after are missing
	const cut = first.steps.findIndex((step) => step.kind === "slots");
	const partial = apply(emptyContext(), first.steps.slice(0, cut));
	const resumed = planned(
		planImport(doc, partial, {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	assert.deepEqual(
		resumed.steps.map((step) => step.kind),
		[
			"slots",
			"day",
			"slots",
			"day",
			"pathway",
			"pathway_reminders",
			"history",
			"pathway",
		],
	);
	const done = apply(partial, resumed.steps);
	assert.deepEqual(
		planned(
			planImport(doc, done, {
				today: TODAY,
				now: NOW,
				newId: ids(),
				history: "apply",
			}),
		).steps,
		[],
	);
});

// A slot as the account holds it: as save_program_day leaves it, or configured as a plan says
function storedSlot(
	dayId: string,
	plan: SlotPlan,
	i: number,
	configured: boolean,
): ExistingSlot {
	const sets = configured
		? plan.sets
		: [1, 2, 3].map((n) => ({
				rep_min: 8,
				rep_max: 12,
				load_rule: n === 1 ? ("none" as const) : ("same" as const),
				load_value: null,
				rest_seconds: null,
				label: null,
			}));
	return {
		id: `slot-${i + 1}`,
		program_day_id: dayId,
		position: i + 1,
		movement_id: plan.movement_id,
		superset_group: configured ? plan.superset_group : null,
		...(configured
			? plan.settings
			: {
					progression_rule: "all_sets",
					rest_seconds: null,
					rest_per_side: false,
					is_key_lift: false,
					finisher_kind: null,
					finisher_count: null,
					finisher_load_step: null,
					finisher_rest_seconds: null,
					finisher_movement_id: null,
				}),
		tempo: configured ? plan.settings.tempo || null : null,
		note: configured ? plan.settings.note || null : null,
		set_prescriptions: sets.map((set, n) => ({ ...set, position: n + 1 })),
		slot_alternatives: plan.alternatives.map((a, n) => ({
			movement_id: a.movement_id,
			position: n + 1,
			reason: configured ? a.reason : null,
		})),
	};
}

test("a day an import left unconfigured gets the file's settings; a day configured otherwise is kept, with a warning", () => {
	const doc = parsed(
		JSON.stringify({
			format: "hero-app.pathway",
			version: 1,
			programs: [
				{
					name: "Programme A",
					days: [
						{
							name: "Jour 1",
							slots: [
								{
									movement: "Mouvement de bibliothèque",
									key_lift: true,
									superset_group: 1,
									sets: [
										{ rep_min: 5, rep_max: 5 },
										{ rep_min: 6, rep_max: 8 },
									],
								},
								{
									movement: "Autre mouvement",
									superset_group: 1,
									alternatives: [{ movement: "Alias 1", reason: "equipment" }],
								},
							],
						},
					],
				},
			],
		}),
	);
	const first = planned(
		planImport(doc, emptyContext(), { today: TODAY, now: NOW, newId: ids() }),
	);
	const slotsStep = first.steps.find((step) => step.kind === "slots");
	if (slotsStep?.kind !== "slots") return assert.fail("no slots step");
	const after = apply(emptyContext(), first.steps);
	const withSlots = (configured: boolean, edit?: Partial<ExistingSlot>) => ({
		...after,
		slots: slotsStep.slots.map((plan, i) => ({
			...storedSlot(slotsStep.dayId, plan, i, configured),
			...(i === 0 ? edit : {}),
		})),
	});
	const again = (ctx: ImportContext) =>
		planned(planImport(doc, ctx, { today: TODAY, now: NOW, newId: ids() }));

	// Cut between save_program_day and save_slot: the slots get their settings, nothing is recreated
	const resumed = again(withSlots(false));
	assert.deepEqual(
		resumed.steps.map((step) => step.kind),
		["slot_settings"],
	);
	const step = resumed.steps[0];
	if (step.kind !== "slot_settings") return assert.fail("no slot settings");
	assert.deepEqual(step.slotIds, ["slot-1", "slot-2"]);
	assert.deepEqual(step.slots, slotsStep.slots);
	assert.deepEqual(resumed.warnings, []);

	// Configured as the file says: nothing to do, nothing to say
	const done = again(withSlots(true));
	assert.deepEqual(done.steps, []);
	assert.deepEqual(done.warnings, []);

	// Configured otherwise since (the user's own change): kept, and said
	for (const ctx of [
		withSlots(true, { rest_seconds: 90 }),
		withSlots(false, { rest_seconds: 90 }),
	]) {
		const kept = again(ctx);
		assert.deepEqual(kept.steps, []);
		assert.deepEqual(kept.warnings, [
			"Les exercices de « Programme A · Jour 1 » ne sont pas modifiés : ce jour existe déjà.",
		]);
	}
});

test("a slot imported without sets gets the default of its movement: 30-45 seconds when timed", () => {
	const ctx = emptyContext();
	ctx.movements[2].measure = "duration";
	const plan = planned(
		planImport(
			parsed(
				JSON.stringify({
					format: "hero-app.pathway",
					version: 1,
					movements: [{ name: "Exercice 1", measure: "duration" }],
					programs: [
						{
							name: "Programme A",
							days: [
								{
									name: "Jour 1",
									slots: [
										{ movement: "Exercice 1" },
										{ movement: "Autre mouvement" },
										{ movement: "Mouvement de bibliothèque" },
									],
								},
							],
						},
					],
				}),
			),
			ctx,
			{ today: TODAY, now: NOW, newId: ids() },
		),
	);
	const step = plan.steps.find((s) => s.kind === "slots");
	if (step?.kind !== "slots") return assert.fail("no slots step");
	assert.deepEqual(
		step.slots.map((slot) =>
			slot.sets.map((set) => `${set.rep_min}-${set.rep_max}`).join(" "),
		),
		["30-45 30-45 30-45", "30-45 30-45 30-45", "8-12 8-12 8-12"],
	);
});

test("a pathway created by an import cut before its archive and confirmations says so when imported again", () => {
	const doc = parsed(
		JSON.stringify({
			format: "hero-app.pathway",
			version: 1,
			pathways: [
				{
					name: "Parcours A",
					archived: true,
					stages: [
						{
							name: "Étape 1",
							criteria: [
								{
									kind: "manual",
									label: "Phrase à confirmer.",
									confirmed_on: "2026-12-01",
								},
							],
						},
					],
				},
			],
		}),
	);
	const first = planned(
		planImport(doc, emptyContext(), { today: TODAY, now: NOW, newId: ids() }),
	);
	const step = first.steps[0];
	if (step.kind !== "pathway") return assert.fail("no pathway step");
	assert.equal(step.archived, true);
	assert.equal(step.confirmations.length, 1);
	// save_pathway ran, the writes after it did not
	const cut = apply(emptyContext(), [
		{ ...step, archived: false, confirmations: [] },
	]);
	const again = planned(
		planImport(doc, cut, { today: TODAY, now: NOW, newId: ids() }),
	);
	assert.deepEqual(again.steps, []);
	assert.deepEqual(again.warnings, [
		"« Parcours A » est archivé dans le fichier, pas dans ton compte : il est gardé tel quel.",
		"Un critère confirmé dans le fichier ne l’est pas dans « Parcours A » : il est gardé tel quel.",
	]);
	// The whole import: nothing to say
	const whole = apply(emptyContext(), first.steps);
	assert.deepEqual(
		planned(planImport(doc, whole, { today: TODAY, now: NOW, newId: ids() }))
			.warnings,
		[],
	);
});

test("a changed file updates the pathway, keeps its ids and a confirmed manual criterion", () => {
	const doc = parsed(EXAMPLE);
	const first = planned(
		planImport(doc, emptyContext(), { today: TODAY, now: NOW, newId: ids() }),
	);
	const after = apply(emptyContext(), first.steps);
	const pathway = after.pathways.find(
		(p) => p.name === "Parcours exemple",
	) as ExistingPathway;
	const manual = pathway.criteria.find(
		(c) => c.kind === "manual" && c.role === "advance",
	);
	if (!manual) return assert.fail("no manual criterion");
	manual.confirmed_on = "2026-10-20";

	const changed = JSON.parse(EXAMPLE);
	changed.pathways[0].stages[0].criteria[2].count_min = 10;
	changed.pathways[0].stages.splice(2, 1);
	changed.programs[0].days[0].cadence = null;
	const plan = planned(
		planImport(parsed(JSON.stringify(changed)), after, {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	assert.deepEqual(
		plan.steps.map((step) => step.kind),
		["cadence", "pathway"],
	);
	assert.deepEqual(plan.summary.pathways.updated, ["Parcours exemple"]);
	const step = plan.steps[1];
	if (step.kind !== "pathway") return assert.fail("no pathway step");
	assert.equal(step.id, pathway.id);
	assert.equal(step.position, null);
	// A stage missing from the file is kept, after the others
	assert.deepEqual(
		step.document.stages.map((s) => s.name),
		["Étape 1", "Étape 2", "Étape 3"],
	);
	assert.deepEqual(
		step.document.stages.map((s) => s.id),
		pathway.stages.map((s) => s.id),
	);
	// The unchanged criteria keep their ids; the manual one keeps its confirmation through save_pathway
	const before = pathway.criteria
		.filter((c) => c.stage_id === pathway.stages[0].id)
		.map((c) => c.id);
	const now = step.document.stages[0].criteria.map((c) => c.id);
	assert.deepEqual(
		[now[0], now[1], now[3], now[4]],
		[before[0], before[1], before[3], before[4]],
	);
	assert.notEqual(now[2], before[2]);
	assert.equal(now[3], manual.id);
	assert.ok(
		plan.warnings.includes(
			"L’étape « Étape 3 » de « Parcours exemple » n’est pas dans le fichier : elle est gardée telle quelle.",
		),
	);
});

test("names resolve in the account: own movements first, then the library by name or alias", () => {
	const ctx = emptyContext();
	ctx.indicators.push({
		id: "ind-1",
		name: "indicateur a",
		kind: "scale",
		min_value: 0,
		max_value: 10,
		unit: null,
		choices: [],
		group_name: null,
		cadence: "daily",
		lower_is_better: null,
		position: 4,
		archived_at: null,
		pinned: false,
	});
	ctx.programs.push({
		id: "prog-1",
		name: "Routine B",
		created_at: "2026-01-01T00:00:00Z",
		program_days: [
			{
				id: "day-1",
				name: "Jour 1",
				position: 1,
				cadence: "free",
				cadence_count: null,
				min_gap_hours: null,
				slots: [{ count: 2 }],
			},
		],
	});
	const plan = planned(
		planImport(
			{
				format: "hero-app.pathway",
				version: 1,
				indicators: [{ name: "Indicateur A", type: "scale" }],
				movements: [{ name: "alias 2" }],
				programs: [
					{
						name: "Routine C",
						days: [
							{
								name: "Jour 1",
								slots: [
									{ movement: "MOUVEMENT DE BIBLIOTHÈQUE" },
									{
										movement: "Alias 1",
										alternatives: [{ movement: "Autre mouvement" }],
									},
								],
							},
						],
					},
				],
				pathways: [
					{
						name: "Parcours exemple",
						stages: [
							{
								name: "Étape 1",
								days: [{ program: "routine b", day: "jour 1" }],
								criteria: [
									{
										kind: "indicator",
										indicator: "INDICATEUR A",
										aggregate: "average",
										comparator: "lte",
										threshold: 3,
										window_days: 7,
										min_entries: 5,
									},
								],
							},
						],
					},
				],
			},
			ctx,
			{ today: TODAY, now: NOW, newId: ids() },
		),
	);
	assert.deepEqual(plan.summary.indicators, {
		created: [],
		existing: ["indicateur a"],
	});
	assert.deepEqual(plan.summary.movements, { created: [], reused: 1 });
	const slots = plan.steps.find((step) => step.kind === "slots");
	assert.deepEqual(
		slots?.kind === "slots" &&
			slots.slots.map((s) => [
				s.movement_id,
				s.alternatives.map((a) => a.movement_id),
			]),
		[
			["own-1", []],
			["lib-1", ["lib-2"]],
		],
	);
	const pathway = plan.steps.find((step) => step.kind === "pathway");
	assert.equal(
		pathway?.kind === "pathway" &&
			pathway.document.stages[0].criteria[0].indicator_id,
		"ind-1",
	);
	assert.deepEqual(
		pathway?.kind === "pathway" && pathway.document.stages[0].program_day_ids,
		["day-1"],
	);
});

test("names that point nowhere, a choice read by a criterion and a changed kind are refused", () => {
	const ctx = emptyContext();
	ctx.indicators.push({
		id: "ind-1",
		name: "Indicateur D",
		kind: "choice",
		min_value: null,
		max_value: null,
		unit: null,
		choices: ["Choix 1", "Choix 2"],
		group_name: null,
		cadence: "daily",
		lower_is_better: null,
		position: 1,
		archived_at: null,
		pinned: false,
	});
	const result = planImport(
		{
			format: "hero-app.pathway",
			version: 1,
			indicators: [{ name: "Indicateur D", type: "scale" }],
			programs: [
				{
					name: "Routine A",
					days: [{ name: "Jour 1", slots: [{ movement: "Mouvement X" }] }],
				},
			],
			pathways: [
				{
					name: "Parcours exemple",
					stages: [
						{
							name: "Étape 1",
							days: [{ program: "Routine A", day: "Jour 9" }],
							criteria: [
								{
									kind: "indicator",
									indicator: "Indicateur D",
									aggregate: "average",
									comparator: "lte",
									threshold: 1,
									window_days: 7,
									min_entries: 3,
								},
								{
									kind: "indicator",
									indicator: "Indicateur Z",
									aggregate: "average",
									comparator: "lte",
									threshold: 1,
									window_days: 7,
									min_entries: 3,
								},
								{
									kind: "sessions",
									measure: "sessions",
									day: { program: "Routine Z", day: "Jour 1" },
									count_min: 2,
								},
								{
									kind: "indicator",
									indicator: "Indicateur D",
									aggregate: "average",
									comparator: "lte",
									threshold: 1,
									window_days: 7,
									min_entries: 3,
									count_min: 2,
								},
							],
						},
					],
					history: [
						{ kind: "start", stage: "Étape 9", effective_on: "2026-10-01" },
						{ kind: "advance", stage: "Étape 1", effective_on: "2026-12-06" },
					],
				},
			],
		},
		ctx,
		{ today: TODAY, now: NOW, newId: ids() },
	);
	assert.equal(result.ok, false);
	if (result.ok) return;
	assert.deepEqual(result.errors.map(errorText), [
		"indicators[0].type : « Indicateur D » existe déjà avec le type choice : le type d’un indicateur ne change pas",
		"programs[0].days[0].slots[0].movement : mouvement inconnu « Mouvement X » : ni dans tes mouvements, ni dans la bibliothèque. Déclare-le dans « movements » pour le créer.",
		"pathways[0].stages[0].criteria[0].indicator : « Indicateur D » est un indicateur à choix : un critère ne peut pas le lire",
		"pathways[0].stages[0].criteria[1].indicator : indicateur inconnu « Indicateur Z » : ni dans ce fichier, ni dans ton journal",
		"pathways[0].stages[0].criteria[2].day.program : programme inconnu « Routine Z »",
		"pathways[0].stages[0].criteria[3].indicator : « Indicateur D » est un indicateur à choix : un critère ne peut pas le lire",
		"pathways[0].stages[0].days[0].day : jour inconnu « Jour 9 » dans « Routine A »",
		"pathways[0].history[0].stage : étape inconnue « Étape 9 » dans « Parcours exemple »",
		"pathways[0].history[1].effective_on : un passage ne peut pas être daté après aujourd’hui",
	]);
});

test("a criterion is checked against the database's rules once its indicator is known", () => {
	const doc = parsed(EXAMPLE);
	const stage = doc.pathways?.[0].stages[1];
	const weekly = stage?.criteria?.[2];
	if (weekly?.kind !== "indicator") return assert.fail();
	weekly.window_days = 10;
	const pathway = doc.pathways?.[0];
	if (!pathway) return assert.fail();
	pathway.baseline = null;
	const result = planImport(doc, emptyContext(), {
		today: TODAY,
		now: NOW,
		newId: ids(),
	});
	assert.equal(result.ok, false);
	if (result.ok) return;
	assert.deepEqual(result.errors.map(errorText), [
		"pathways[0].stages[1].criteria[0].criteria[0] : Ce parcours n’a pas de période de référence.",
		"pathways[0].stages[1].criteria[2] : Un indicateur noté chaque semaine se lit sur un nombre entier de semaines (7, 14, 28…).",
	]);
});

test("a third pinned indicator is not pinned", () => {
	const plan = planned(
		planImport(
			{
				format: "hero-app.pathway",
				version: 1,
				indicators: ["A", "B", "C"].map((letter) => ({
					name: `Indicateur ${letter}`,
					type: "yes_no" as const,
					pinned: true,
				})),
			},
			emptyContext(),
			{ today: TODAY, now: NOW, newId: ids() },
		),
	);
	assert.deepEqual(
		plan.steps.map((step) => step.kind === "indicator" && step.row.pinned),
		[true, true, false],
	);
	assert.deepEqual(plan.warnings, [
		"« Indicateur C » n’est pas épinglé : 2 indicateurs au plus.",
	]);
});

test("an archived indicator is imported off the home screen", () => {
	const plan = planned(
		planImport(
			{
				format: "hero-app.pathway",
				version: 1,
				indicators: [
					{
						name: "Indicateur A",
						type: "yes_no",
						pinned: true,
						archived: true,
					},
				],
			},
			emptyContext(),
			{ today: TODAY, now: NOW, newId: ids() },
		),
	);
	assert.deepEqual(
		plan.steps.map((step) => step.kind === "indicator" && step.row.pinned),
		[false],
	);
	assert.deepEqual(plan.warnings, []);
});

test("an indicator already in the account with other settings keeps them, with a warning", () => {
	const options = () => ({ today: TODAY, now: NOW, newId: ids() });
	const first: ImportDocument = {
		format: "hero-app.pathway",
		version: 1,
		indicators: [
			{ name: "Indicateur A", type: "scale", min: 0, max: 10 },
			{ name: "Indicateur B", type: "number", min: 0 },
			{ name: "Indicateur C", type: "choice", choices: ["Choix 1", "Choix 2"] },
			{ name: "Indicateur D", type: "yes_no" },
			{ name: "Indicateur E", type: "number", unit: "u1" },
		],
	};
	const ctx = apply(
		emptyContext(),
		planned(planImport(first, emptyContext(), options())).steps,
	);
	const plan = planned(
		planImport(
			{
				format: "hero-app.pathway",
				version: 1,
				indicators: [
					{ name: "indicateur a", type: "scale", min: 1, max: 5 },
					{ name: "Indicateur B", type: "number", min: 0, cadence: "weekly" },
					{
						name: "Indicateur C",
						type: "choice",
						choices: ["Choix 1", "Choix 3"],
					},
					{ name: "Indicateur D", type: "yes_no" },
					{ name: "Indicateur E", type: "number", unit: "u2" },
				],
			},
			ctx,
			options(),
		),
	);
	assert.deepEqual(plan.steps, []);
	assert.deepEqual(plan.warnings, [
		"« Indicateur A » existe déjà avec d’autres réglages (bornes) : ceux de ton compte sont gardés. Vérifie les seuils des critères qui le lisent.",
		"« Indicateur B » existe déjà avec d’autres réglages (fréquence) : ceux de ton compte sont gardés. Vérifie les seuils des critères qui le lisent.",
		"« Indicateur C » existe déjà avec d’autres réglages (choix) : ceux de ton compte sont gardés.",
		"« Indicateur E » existe déjà avec d’autres réglages (unité) : ceux de ton compte sont gardés. Vérifie les seuils des critères qui le lisent.",
	]);
});

test("an indicator's help is imported, fills an indicator without one and never replaces the user's", () => {
	const options = () => ({ today: TODAY, now: NOW, newId: ids() });
	const first = parsed(
		JSON.stringify({
			format: "hero-app.pathway",
			version: 1,
			indicators: [
				{ name: "Indicateur A", type: "yes_no", help: "  Aide A  " },
				{ name: "Indicateur B", type: "yes_no" },
				{ name: "Indicateur C", type: "yes_no", help: "Aide C" },
				{ name: "Indicateur D", type: "yes_no", help: "" },
			],
		}),
	);
	const created = planned(planImport(first, emptyContext(), options()));
	assert.deepEqual(
		created.steps.map((step) => step.kind === "indicator" && step.row.help),
		["Aide A", null, "Aide C", null],
	);
	const ctx = apply(emptyContext(), created.steps);

	const second = parsed(
		JSON.stringify({
			format: "hero-app.pathway",
			version: 1,
			indicators: [
				{ name: "Indicateur A", type: "yes_no", help: "Aide A" },
				{ name: "Indicateur B", type: "yes_no", help: "Aide B" },
				{ name: "Indicateur C", type: "yes_no", help: "Autre aide" },
				{ name: "Indicateur D", type: "yes_no" },
			],
		}),
	);
	const plan = planned(planImport(second, ctx, options()));
	const b = ctx.indicators.find((i) => i.name === "Indicateur B");
	assert.deepEqual(plan.steps, [
		{
			kind: "indicator_help",
			label: "Aide de « Indicateur B »",
			id: b?.id,
			help: "Aide B",
		},
	]);
	assert.deepEqual(plan.warnings, [
		"« Indicateur C » a déjà une aide, différente de celle du fichier : la tienne est gardée.",
	]);

	// Once given, the same file plans nothing more
	const again = planned(planImport(second, apply(ctx, plan.steps), options()));
	assert.deepEqual(again.steps, []);
	assert.equal(again.warnings.length, 1);
});

test("an indicator's help is checked: 500 characters at most", () => {
	const result = parseImport(
		JSON.stringify({
			format: "hero-app.pathway",
			version: 1,
			indicators: [
				{ name: "Indicateur A", type: "yes_no", help: "a".repeat(501) },
			],
		}),
	);
	assert.equal(result.ok, false);
	if (!result.ok) assert.equal(result.errors[0].path, "indicators[0].help");
});

test("an indicator's period and session days are imported on the indicators it creates", () => {
	const plan = planned(
		planImport(
			parsed(
				JSON.stringify({
					format: "hero-app.pathway",
					version: 1,
					indicators: [
						{
							name: "Indicateur A",
							type: "scale",
							ask_on_session_day: true,
							ask_from: "2026-12-01",
							ask_until: "2026-12-07",
						},
						{ name: "Indicateur B", type: "yes_no", ask_from: "2026-12-01" },
						{ name: "Indicateur C", type: "yes_no" },
					],
				}),
			),
			emptyContext(),
			{ today: TODAY, now: NOW, newId: ids() },
		),
	);
	assert.deepEqual(
		plan.steps.map(
			(step) =>
				step.kind === "indicator" && [
					step.row.ask_on_session_day,
					step.row.ask_from,
					step.row.ask_until,
				],
		),
		[
			[true, "2026-12-01", "2026-12-07"],
			[false, "2026-12-01", null],
			[false, null, null],
		],
	);
});

test("an indicator's period and session days are checked", () => {
	const errors = (indicator: Record<string, unknown>) => {
		const result = parseImport(
			JSON.stringify({
				format: "hero-app.pathway",
				version: 1,
				indicators: [indicator],
			}),
		);
		return result.ok ? [] : result.errors.map(errorText);
	};
	assert.deepEqual(
		errors({
			name: "Indicateur A",
			type: "yes_no",
			ask_from: "2026-12-08",
			ask_until: "2026-12-07",
		}),
		["indicators[0].ask_until : La fin de la période vient après son début."],
	);
	assert.deepEqual(
		errors({ name: "Indicateur A", type: "yes_no", ask_from: "8 déc." }),
		["indicators[0].ask_from : jour attendu au format AAAA-MM-JJ"],
	);
	assert.deepEqual(
		errors({
			name: "Indicateur A",
			type: "yes_no",
			ask_after: { program: "Routine A", day: "Jour 1" },
			ask_on_session_day: true,
		}),
		[
			"indicators[0].ask_on_session_day : un indicateur a une seule condition : « ask_after », « ask_on_session_day » ou « ask_if »",
		],
	);
	assert.deepEqual(
		errors({
			name: "Indicateur A",
			type: "yes_no",
			cadence: "periodic",
			interval_days: 28,
			ask_on_session_day: true,
		}),
		[
			"indicators[0].ask_on_session_day : un indicateur « periodic » n’a pas de condition",
		],
	);
});

test("a pathway's reminders are added once; those already there keep their note and state", () => {
	const options = () => ({ today: TODAY, now: NOW, newId: ids() });
	const file = (reminders: unknown[]) =>
		parsed(
			JSON.stringify({
				format: "hero-app.pathway",
				version: 1,
				pathways: [
					{ name: "Parcours A", stages: [{ name: "Étape 1" }], reminders },
				],
			}),
		);
	const first = planned(
		planImport(
			file([{ after_days: 41, label: "Rappel A" }]),
			emptyContext(),
			options(),
		),
	);
	const account = apply(emptyContext(), first.steps);
	const reminders = (account.pathways[0] as FakePathway).reminders ?? [];
	assert.equal(reminders.length, 1);
	reminders[0].done_on = "2026-12-04";

	const second = planned(
		planImport(
			file([
				{ after_days: 41, label: "Rappel A", note: "Autre note" },
				{ after_days: 83, label: "Rappel B", note: "Note B" },
			]),
			account,
			options(),
		),
	);
	assert.deepEqual(
		second.steps.map((step) => step.kind),
		["pathway_reminders"],
	);
	assert.equal(second.summary.reminders, 1);
	const step = second.steps[0];
	assert.ok(step.kind === "pathway_reminders");
	assert.deepEqual(
		step.rows.map((row) => [
			row.pathway_id,
			row.after_days,
			row.label,
			row.note,
		]),
		[[account.pathways[0].id, 83, "Rappel B", "Note B"]],
	);
	const after = apply(account, second.steps);
	assert.equal(after.pathways[0].reminders?.[0].label, "Rappel A");
	assert.deepEqual(
		planned(
			planImport(
				file([{ after_days: 83, label: "Rappel B" }]),
				after,
				options(),
			),
		).steps,
		[],
	);
});

test("a pathway's reminders are checked", () => {
	const result = parseImport(
		JSON.stringify({
			format: "hero-app.pathway",
			version: 1,
			pathways: [
				{
					name: "Parcours A",
					stages: [{ name: "Étape 1" }],
					reminders: [{ after_days: -1, label: "" }],
				},
			],
		}),
	);
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.deepEqual(
			result.errors.map((error) => error.path),
			["pathways[0].reminders[0].after_days", "pathways[0].reminders[0].label"],
		);
	}
});

// Export and back ---------------------------------------------------------------------------------

function exportOf(ctx: ImportContext) {
	const indicators = new Map(ctx.indicators.map((i) => [i.id, i.name]));
	const days = new Map(
		ctx.programs.flatMap((program) =>
			program.program_days.map(
				(day) => [day.id, { program: program.name, day: day.name }] as const,
			),
		),
	);
	return exportPathways(ctx.pathways as FakePathway[], { indicators, days });
}

test("the export of a pathway reads back into an empty account as the same pathway", () => {
	const doc = parsed(EXAMPLE);
	const first = planned(
		planImport(doc, emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	const account = apply(emptyContext(), first.steps);
	const pathway = account.pathways[0];
	const manual = pathway.criteria.find(
		(c) => c.kind === "manual" && c.role === "advance",
	);
	if (manual) manual.confirmed_on = "2026-10-20";
	const exported = exportOf(account);

	// Every key of the example's pathways comes back, the confirmation of the manual criterion too
	const expected = JSON.parse(EXAMPLE).pathways;
	expected[0].stages[0].criteria[3].confirmed_on = "2026-10-20";
	assert.deepEqual(exported, expected);

	const again = parsed(
		JSON.stringify({
			format: "hero-app.export",
			version: 1,
			indicators: doc.indicators,
			movements: doc.movements,
			programs: doc.programs,
			pathways: exported,
		}),
	);
	const second = planned(
		planImport(again, emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
			history: "apply",
		}),
	);
	const copy = apply(emptyContext(), second.steps);
	assert.deepEqual(exportOf(copy), exported);
	// A confirmed manual criterion is confirmed again in the new account
	assert.equal(
		copy.pathways[0].criteria.find(
			(c) => c.kind === "manual" && c.role === "advance",
		)?.confirmed_on,
		"2026-10-20",
	);
	assert.equal(copy.pathways[0].transitions.length, 2);
});

test("a logged set's target is refused when its rep_max is under its rep_min", () => {
	const result = checkImport({
		format: "hero-app.pathway",
		version: 2,
		sessions: [
			{
				date: "2026-11-30",
				exercises: [
					{
						movement: "Exercice 1",
						sets: [
							{
								load_kg: 20,
								reps: 8,
								target: { load_kg: 20, rep_min: 8, rep_max: 6 },
							},
						],
					},
				],
			},
		],
	});
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.deepEqual(result.errors.map(errorText), [
			"sessions[0].exercises[0].sets[0].target.rep_max : « rep_max » ne peut pas être inférieur à « rep_min »",
		]);
	}
});

// Performance criteria, periodic indicators and the new progression rules ---------------------------

const PERFORMANCE_FILE = {
	format: "hero-app.pathway",
	version: 1,
	indicators: [
		{
			name: "Indicateur A",
			type: "number",
			min: 0,
			cadence: "periodic",
			interval_days: 28,
			lower_is_better: true,
		},
		{ name: "Indicateur B", type: "scale", min: 0, max: 10 },
	],
	programs: [
		{
			name: "Routine A",
			days: [
				{
					name: "Jour 1",
					slots: [
						{
							movement: "Autre mouvement",
							progression_rule: "duration",
							progression_step: 10,
						},
						{
							movement: "Alias 1",
							progression_rule: "volume_then_load",
						},
					],
				},
			],
		},
	],
	pathways: [
		{
			name: "Parcours exemple",
			baseline: { from: "2026-11-01", to: "2026-11-07" },
			stages: [
				{
					name: "Étape 1",
					criteria: [
						{
							kind: "performance",
							movement: "Autre mouvement",
							measure: "reps",
							sets: 3,
							reps: 20,
							weight: 0.5,
						},
						{
							kind: "performance",
							movement: "Autre mouvement",
							measure: "duration",
							sets: 2,
							seconds: 45,
							window_days: 28,
						},
						{
							kind: "indicator",
							indicator: "Indicateur B",
							aggregate: "average",
							comparator: "lte",
							threshold: -30,
							reference: "baseline",
							reference_mode: "percent",
							window_days: 7,
							min_entries: 3,
						},
					],
				},
			],
		},
	],
};

function performanceFile(change?: (file: typeof PERFORMANCE_FILE) => void) {
	const file = structuredClone(PERFORMANCE_FILE);
	change?.(file);
	return file;
}

test("a periodic indicator, performance criteria, a % gap and the new progression rules are imported", () => {
	const plan = planned(
		planImport(parsed(JSON.stringify(PERFORMANCE_FILE)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	const indicators = plan.steps.flatMap((step) =>
		step.kind === "indicator" ? [step.row] : [],
	);
	assert.equal(indicators[0].cadence, "periodic");
	assert.equal(indicators[0].interval_days, 28);
	assert.equal(indicators[1].cadence, "daily");
	assert.equal(indicators[1].interval_days, null);

	const slots = plan.steps.flatMap((step) =>
		step.kind === "slots" ? step.slots : [],
	);
	assert.equal(slots[0].movement_id, "lib-2");
	assert.equal(slots[0].settings.progression_rule, "duration");
	assert.equal(slots[0].settings.progression_step, 10);
	assert.equal(slots[1].settings.progression_rule, "volume_then_load");
	assert.equal(slots[1].settings.progression_step ?? null, null);

	const pathway = plan.steps.find((step) => step.kind === "pathway");
	assert.ok(pathway?.kind === "pathway");
	const [reps, duration, gap] = pathway.document.stages[0].criteria;
	assert.deepEqual(
		{
			kind: reps.kind,
			movement_id: reps.movement_id,
			perf_metric: reps.perf_metric,
			perf_sets: reps.perf_sets,
			perf_reps: reps.perf_reps,
			perf_weight: reps.perf_weight,
			perf_duration_seconds: reps.perf_duration_seconds,
			window_days: reps.window_days,
		},
		{
			kind: "performance",
			movement_id: "lib-2",
			perf_metric: "reps",
			perf_sets: 3,
			perf_reps: 20,
			perf_weight: 0.5,
			perf_duration_seconds: null,
			window_days: null,
		},
	);
	assert.equal(duration.perf_metric, "duration");
	assert.equal(duration.perf_duration_seconds, 45);
	assert.equal(duration.perf_reps, null);
	assert.equal(duration.window_days, 28);
	assert.equal(gap.reference, "baseline");
	assert.equal(gap.reference_mode, "percent");
	assert.equal(reps.reference_mode, "absolute");
});

test("an old file without the new keys imports as before", () => {
	const plan = planned(
		planImport(parsed(EXAMPLE), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	for (const step of plan.steps) {
		if (step.kind === "indicator") assert.equal(step.row.interval_days, null);
		if (step.kind === "pathway") {
			for (const stage of step.document.stages) {
				for (const c of stage.criteria) {
					assert.equal(c.reference_mode, "absolute");
					assert.equal(c.movement_id, null);
					assert.equal(c.perf_metric, null);
				}
			}
		}
	}
});

test("the export of performance criteria and a % gap reads back as the same file", () => {
	const doc = parsed(JSON.stringify(PERFORMANCE_FILE));
	const first = planned(
		planImport(doc, emptyContext(), { today: TODAY, now: NOW, newId: ids() }),
	);
	const account = apply(emptyContext(), first.steps);
	const movements = new Map(account.movements.map((m) => [m.id, m.name]));
	const indicators = new Map(account.indicators.map((i) => [i.id, i.name]));
	const exported = exportPathways(account.pathways as FakePathway[], {
		indicators,
		days: new Map(),
		movements,
	});
	assert.deepEqual(exported, PERFORMANCE_FILE.pathways);

	// Without the names map, the movement read with the criterion gives its name
	const withJoin = (account.pathways as FakePathway[]).map((pathway) => ({
		...pathway,
		criteria: pathway.criteria.map((c) => ({
			...c,
			movement: c.movement_id
				? { name: movements.get(c.movement_id) ?? "" }
				: null,
		})),
	}));
	assert.deepEqual(
		exportPathways(withJoin, { indicators, days: new Map() }),
		PERFORMANCE_FILE.pathways,
	);
});

test("the keys of a periodic indicator, a performance criterion and a progression step are checked", () => {
	const shape = checkImport(
		performanceFile((file) => {
			delete (file.indicators[0] as { interval_days?: number }).interval_days;
			(file.indicators[1] as { interval_days?: number }).interval_days = 7;
			(
				file.programs[0].days[0].slots[1] as { progression_step?: number }
			).progression_step = 5;
			(file.pathways[0].stages[0] as { watch?: unknown[] }).watch = [
				{
					kind: "performance",
					movement: "Autre mouvement",
					measure: "reps",
					reps: 3,
					action: "alert",
				},
			];
		}),
	);
	assert.equal(shape.ok, false);
	if (!shape.ok) {
		assert.deepEqual(shape.errors.map(errorText).sort(), [
			"indicators[0].interval_days : un indicateur « periodic » dit tous les combien de jours il se note (« interval_days »)",
			"indicators[1].interval_days : « interval_days » ne sert qu’avec la cadence periodic",
			"pathways[0].stages[0].watch[0].kind : « kind » doit valoir indicator, sessions, episode, manual",
			"programs[0].days[0].slots[1].progression_step : « progression_step » ne sert qu’avec la règle duration",
		]);
	}

	const plan = planImport(
		parsed(
			JSON.stringify(
				performanceFile((file) => {
					const [reps, duration] = file.pathways[0].stages[0].criteria as {
						movement?: string;
						reps?: number;
						seconds?: number;
					}[];
					reps.movement = "Mouvement inconnu";
					delete duration.seconds;
				}),
			),
		),
		emptyContext(),
		{ today: TODAY, now: NOW, newId: ids() },
	);
	assert.equal(plan.ok, false);
	if (!plan.ok) {
		const lines = plan.errors.map(errorText);
		assert.ok(
			lines.some((line) =>
				line.startsWith("pathways[0].stages[0].criteria[0].movement :"),
			),
			lines.join("\n"),
		);
		assert.ok(
			lines.includes(
				"pathways[0].stages[0].criteria[1].seconds : une performance en durée dit sa cible en secondes (« seconds »)",
			),
			lines.join("\n"),
		);
	}
});

// Places, a variant's own dose and the place of a session (ADR-0013)
const PLACES_FILE = {
	format: "hero-app.export",
	version: 4,
	places: [
		{
			name: "Lieu A",
			equipment: ["dumbbell", "bands"],
			band_levels: 5,
			dumbbell_min_kg: 2,
			dumbbell_step_kg: 2,
		},
		{ name: "Lieu B" },
	],
	programs: [
		{
			name: "Programme A",
			days: [
				{
					name: "Jour 1",
					slots: [
						{
							movement: "Autre mouvement",
							alternatives: [
								{
									movement: "Alias 1",
									reason: "equipment",
									label: "Version A",
									sets: 2,
									rep_min: 15,
									rep_max: 20,
									load_kg: 3,
								},
							],
						},
					],
				},
			],
		},
	],
	sessions: [
		{
			date: "2026-12-01",
			place: "Lieu A",
			program: "Programme A",
			program_day: "Jour 1",
			exercises: [
				{
					movement: "Alias 1",
					variant_of: "Autre mouvement",
					sets: [{ load_kg: 3, reps: 15 }],
				},
			],
		},
	],
};

test("places, a variant's dose and a session's place are imported; a place already there is kept", () => {
	const plan = planned(
		planImport(parsed(JSON.stringify(PLACES_FILE)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	const places = plan.steps.flatMap((step) =>
		step.kind === "places" ? step.rows : [],
	);
	assert.deepEqual(
		places.map((place) => [
			place.name,
			place.equipment,
			place.band_levels,
			place.dumbbell_min_kg,
			place.position,
		]),
		[
			["Lieu A", ["dumbbell", "bands"], 5, 2, 0],
			["Lieu B", [], null, null, 1],
		],
	);
	const slots = plan.steps.flatMap((step) =>
		step.kind === "slots" ? step.slots : [],
	);
	assert.deepEqual(slots[0].alternatives, [
		{
			movement_id: "lib-1",
			reason: "equipment",
			dose: {
				label: "Version A",
				set_count: 2,
				rep_min: 15,
				rep_max: 20,
				hold_seconds: null,
				load_kg: 3,
			},
		},
	]);
	const sessions = plan.steps.flatMap((step) =>
		step.kind === "sessions" ? step.sessions : [],
	);
	assert.equal(sessions[0].row?.place_id, places[0].id);

	// The account already has « lieu a »: kept as it is, the session goes there
	const again = planned(
		planImport(
			parsed(JSON.stringify(PLACES_FILE)),
			{
				...emptyContext(),
				places: [
					{
						id: "place-1",
						name: "lieu a",
						equipment: [],
						band_levels: null,
						dumbbell_min_kg: null,
						dumbbell_step_kg: null,
					},
				],
			},
			{ today: TODAY, now: NOW, newId: ids() },
		),
	);
	assert.deepEqual(
		again.steps.flatMap((step) =>
			step.kind === "places" ? step.rows.map((row) => row.name) : [],
		),
		["Lieu B"],
	);
	assert.deepEqual(again.summary.places, {
		created: ["Lieu B"],
		existing: ["Lieu A"],
	});
	const placed = again.steps.flatMap((step) =>
		step.kind === "sessions" ? step.sessions : [],
	);
	assert.equal(placed[0].row?.place_id, "place-1");
});

test("a variant's range is checked; an alternative without a dose plans none", () => {
	const wrong = structuredClone(PLACES_FILE);
	wrong.programs[0].days[0].slots[0].alternatives[0].rep_max = 10;
	const result = parseImport(JSON.stringify(wrong));
	assert.equal(result.ok, false);
	if (!result.ok)
		assert.deepEqual(result.errors.map(errorText), [
			"programs[0].days[0].slots[0].alternatives[0].rep_max : doit valoir au moins « rep_min »",
		]);
	const bare = structuredClone(PLACES_FILE);
	bare.programs[0].days[0].slots[0].alternatives = [
		{ movement: "Alias 1" } as never,
	];
	const plan = planned(
		planImport(parsed(JSON.stringify(bare)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	const slots = plan.steps.flatMap((step) =>
		step.kind === "slots" ? step.slots : [],
	);
	assert.deepEqual(slots[0].alternatives, [
		{ movement_id: "lib-1", reason: null },
	]);
	assert.equal(plan.summary.places?.created.length, 2);
});

test("the export writes places, variants' doses and where each session was done, and reads them back", () => {
	const data = buildExport({
		exportedAt: new Date(NOW),
		indicators: [],
		entries: [],
		movements: [],
		pathways: [],
		activeProgramId: null,
		places: [
			{
				name: "Lieu B",
				position: 1,
				equipment: [],
				band_levels: null,
				dumbbell_min_kg: null,
				dumbbell_step_kg: null,
			},
			{
				name: "Lieu A",
				position: 0,
				equipment: ["bands"],
				band_levels: 4,
				dumbbell_min_kg: null,
				dumbbell_step_kg: null,
			},
		],
		programs: [
			{
				id: "p1",
				name: "Programme A",
				archived_at: null,
				program_days: [
					{
						id: "d1",
						name: "Jour 1",
						position: 0,
						cadence: "free",
						cadence_count: null,
						min_gap_hours: null,
						slots: [
							{
								position: 1,
								is_key_lift: false,
								superset_group: null,
								progression_rule: "all_sets",
								rest_seconds: null,
								rest_per_side: false,
								tempo: null,
								note: null,
								finisher_kind: null,
								finisher_count: null,
								finisher_load_step: null,
								finisher_rest_seconds: null,
								movement: { name: "Autre mouvement" },
								finisher_movement: null,
								alternatives: [
									{
										position: 1,
										reason: null,
										movement: { name: "Alias 1" },
										set_count: 2,
										hold_seconds: 5,
										label: null,
									},
								],
								set_prescriptions: [],
							},
						],
					},
				],
			},
		],
		sessions: [
			{
				date_session: "2026-12-01T11:00:00.000Z",
				started_at: null,
				ended_at: null,
				label: "Jour 1",
				body_weight: 0,
				comment: null,
				is_done: true,
				program_day: { name: "Jour 1", program: { name: "Programme A" } },
				place: { name: "Lieu A" },
				logged_exercises: [
					{
						created_at: "2026-12-01T11:10:00.000Z",
						comment: null,
						slot: { movement: { name: "Autre mouvement" } },
						movement: { name: "Alias 1" },
						logged_sets: [],
					},
				],
			},
		],
	});
	assert.equal(data.version, 4);
	assert.deepEqual(data.places, [
		{ name: "Lieu A", equipment: ["bands"], band_levels: 4 },
		{ name: "Lieu B" },
	]);
	assert.deepEqual(data.programs[0].days?.[0].slots?.[0].alternatives, [
		{ movement: "Alias 1", sets: 2, hold_seconds: 5 },
	]);
	assert.equal(data.sessions[0].place, "Lieu A");
	assert.equal(data.sessions[0].exercises?.[0].variant_of, "Autre mouvement");

	const plan = planned(
		planImport(parsed(JSON.stringify(data)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	assert.deepEqual(plan.summary.places, {
		created: ["Lieu A", "Lieu B"],
		existing: [],
	});
	const slots = plan.steps.flatMap((step) =>
		step.kind === "slots" ? step.slots : [],
	);
	assert.deepEqual(slots[0].alternatives[0].dose, {
		label: null,
		set_count: 2,
		rep_min: null,
		rep_max: null,
		hold_seconds: 5,
		load_kg: null,
	});
});

// The effort tolerance of a slot ------------------------------------------------------------------

test("a slot's effort tolerance is imported, checked, and absent from an older file", () => {
	const file = performanceFile((f) => {
		f.pathways = [];
		Object.assign(f.programs[0].days[0].slots[0], {
			tolerance: {
				pain_max: 3,
				recovery_minutes: 30,
				next_day: true,
				consequence: " Texte A ",
			},
		});
	});
	const plan = planned(
		planImport(parsed(JSON.stringify(file)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	const slots = plan.steps.flatMap((step) =>
		step.kind === "slots" ? step.slots : [],
	);
	assert.deepEqual(slots[0].settings.tolerance, {
		pain_max: 3,
		recovery_minutes: 30,
		next_day: true,
		consequence: "Texte A",
	});
	assert.equal(slots[1].settings.tolerance, null);

	const wrong = performanceFile((f) => {
		Object.assign(f.programs[0].days[0].slots[0], {
			tolerance: { pain_max: 12, other: true },
		});
	});
	const result = parseImport(JSON.stringify(wrong));
	assert.equal(result.ok, false);
});

// Advanced rules: a rolling reference, days in a row, "A ou B", a performance within the tolerance ---

const ADVANCED_FILE = {
	format: "hero-app.pathway",
	version: 1,
	indicators: [
		{ name: "Indicateur A", type: "scale", min: 0, max: 10 },
		{ name: "Indicateur B", type: "yes_no" },
	],
	pathways: [
		{
			name: "Parcours exemple",
			stages: [
				{
					name: "Étape 1",
					criteria: [
						{
							kind: "group",
							min_met: 1,
							criteria: [
								{ kind: "min_days", count_min: 14 },
								{
									kind: "indicator",
									indicator: "Indicateur A",
									aggregate: "consecutive_days",
									comparator: "lte",
									threshold: 1,
									reference: "baseline",
									reference_days: 14,
									reference_stat: "median",
									window_days: 28,
									count_min: 3,
									min_entries: 3,
								},
							],
						},
					],
					watch: [
						{
							kind: "indicator",
							indicator: "Indicateur A",
							aggregate: "consecutive_days",
							comparator: "gte",
							threshold: 2,
							reference: "baseline",
							reference_days: 7,
							reference_stat: "median",
							exclude_indicator: "Indicateur B",
							end_comparator: "lte",
							end_threshold: 1,
							end_count: 2,
							window_days: 28,
							count_min: 2,
							min_entries: 2,
							label: "Message A",
							action: "alert",
						},
					],
				},
			],
		},
	],
};

test("a rolling reference, days in a row and an end condition are imported and read back", () => {
	const doc = parsed(JSON.stringify(ADVANCED_FILE));
	const first = planned(
		planImport(doc, emptyContext(), { today: TODAY, now: NOW, newId: ids() }),
	);
	const pathway = first.steps.find((step) => step.kind === "pathway");
	assert.ok(pathway?.kind === "pathway");
	const watch = pathway.document.stages[0].criteria.find(
		(c) => c.role === "watch",
	);
	assert.ok(watch);
	assert.equal(watch.aggregate, "consecutive_days");
	assert.equal(watch.reference_days, 7);
	assert.equal(watch.reference_stat, "median");
	assert.ok(watch.exclude_indicator_id);
	assert.equal(watch.end_comparator, "lte");
	assert.equal(watch.end_count, 2);

	const account = apply(emptyContext(), first.steps);
	const indicators = new Map(account.indicators.map((i) => [i.id, i.name]));
	const exported = exportPathways(account.pathways as FakePathway[], {
		indicators,
		days: new Map(),
	});
	assert.deepEqual(exported, ADVANCED_FILE.pathways);
});

test("the keys of the advanced rules are checked", () => {
	const file = structuredClone(ADVANCED_FILE);
	const watch = file.pathways[0].stages[0].watch[0] as Record<string, unknown>;
	delete watch.end_count;
	const group = file.pathways[0].stages[0].criteria[0] as {
		criteria: Record<string, unknown>[];
	};
	group.criteria[1].reference = "value";
	file.indicators[1] = {
		name: "Indicateur B",
		type: "scale",
		min: 0,
		max: 10,
	} as never;
	const plan = planImport(parsed(JSON.stringify(file)), emptyContext(), {
		today: TODAY,
		now: NOW,
		newId: ids(),
	});
	assert.equal(plan.ok, false);
	if (!plan.ok) {
		assert.deepEqual(plan.errors.map(errorText).sort(), [
			"pathways[0].stages[0].criteria[0].criteria[1] : « reference_days », « reference_stat » et « exclude_indicator » ne servent qu’avec « reference »: baseline",
			"pathways[0].stages[0].watch[0] : une condition de fin dit « end_comparator », « end_threshold » et « end_count »",
		]);
	}
});

test("a performance within the tolerance is imported and read back", () => {
	const file = performanceFile((f) => {
		(
			f.pathways[0].stages[0].criteria[0] as { within_tolerance?: boolean }
		).within_tolerance = true;
	});
	const first = planned(
		planImport(parsed(JSON.stringify(file)), emptyContext(), {
			today: TODAY,
			now: NOW,
			newId: ids(),
		}),
	);
	const pathway = first.steps.find((step) => step.kind === "pathway");
	assert.ok(pathway?.kind === "pathway");
	assert.equal(
		pathway.document.stages[0].criteria[0].perf_within_tolerance,
		true,
	);
	assert.equal(
		pathway.document.stages[0].criteria[1].perf_within_tolerance,
		false,
	);
	const account = apply(emptyContext(), first.steps);
	const exported = exportPathways(account.pathways as FakePathway[], {
		indicators: new Map(account.indicators.map((i) => [i.id, i.name])),
		days: new Map(),
		movements: new Map(account.movements.map((m) => [m.id, m.name])),
	});
	assert.deepEqual(exported, file.pathways);
});

test("the import never starts a pathway unless the user chose to carry on from the file", () => {
	const file = (archived: boolean) =>
		parsed(
			JSON.stringify({
				format: "hero-app.pathway",
				version: 1,
				pathways: [
					{
						name: "Parcours exemple",
						archived,
						stages: [{ name: "Étape 1" }, { name: "Étape 2" }],
						history: [
							{ kind: "start", stage: "Étape 1", effective_on: "2026-12-01" },
							{ kind: "advance", stage: "Étape 2", effective_on: "2026-12-03" },
						],
					},
				],
			}),
		);
	const planWith = (
		doc: ImportDocument,
		ctx: ImportContext,
		history?: "leave" | "apply",
	) =>
		planned(
			planImport(doc, ctx, { today: TODAY, now: NOW, newId: ids(), history }),
		);
	const starts = [
		{
			name: "Parcours exemple",
			startedOn: "2026-12-01",
			stageName: "Étape 2",
		},
	];

	// Nothing said: not started, and offered to be
	const left = planWith(file(false), emptyContext());
	assert.equal(
		left.steps.some((step) => step.kind === "history"),
		false,
	);
	assert.equal(left.summary.transitions, 0);
	assert.deepEqual(left.fileStarts, starts);
	assert.deepEqual(
		left.followUp.pathways.map((row) => row.name),
		["Parcours exemple"],
	);

	// Chosen: written, and nothing left to start
	const applied = planWith(file(false), emptyContext(), "apply");
	assert.equal(applied.summary.transitions, 2);
	assert.deepEqual(applied.fileStarts, starts);
	assert.deepEqual(applied.followUp.pathways, []);

	// The same file later, the pathway still not started: the choice is offered again
	const later = apply(emptyContext(), left.steps);
	assert.deepEqual(planWith(file(false), later).steps, []);
	assert.deepEqual(planWith(file(false), later).fileStarts, starts);
	assert.equal(planWith(file(false), later, "apply").summary.transitions, 2);

	// Archived: followed by nobody, its history is kept without a question
	const archived = planWith(file(true), emptyContext());
	assert.equal(archived.summary.transitions, 2);
	assert.deepEqual(archived.fileStarts, []);
	assert.deepEqual(archived.followUp.pathways, []);
});

test("a later file without a history leaves a started pathway as it is, and offers no start", () => {
	const file = (history?: unknown[]) =>
		parsed(
			JSON.stringify({
				format: "hero-app.pathway",
				version: 1,
				pathways: [
					{ name: "Parcours exemple", stages: [{ name: "Étape 1" }], history },
				],
			}),
		);
	const plan = (doc: ImportDocument, ctx: ImportContext) =>
		planned(
			planImport(doc, ctx, {
				today: TODAY,
				now: NOW,
				newId: ids(),
				history: "apply",
			}),
		);
	const started = apply(
		emptyContext(),
		plan(
			file([{ kind: "start", stage: "Étape 1", effective_on: "2026-12-01" }]),
			emptyContext(),
		).steps,
	);
	const next = plan(file(), started);
	assert.equal(started.pathways[0].transitions.length, 1);
	assert.deepEqual(next.steps, []);
	assert.deepEqual(next.fileStarts, []);
	assert.deepEqual(next.followUp.pathways, []);
});
