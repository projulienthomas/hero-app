// The complete export read back by the import: an account exported, then imported into an empty
// account and into itself, through a small stand-in for the database that applies a plan's steps as
// the writes would. Neutral names only.
import assert from "node:assert/strict";
import { test } from "node:test";

import { mondayOf } from "../journal/dates.ts";
import {
	buildExport,
	type ExportProgram,
	type ExportSession,
} from "../journal/export.ts";
import type { Indicator } from "../journal/indicators.ts";
import type { Entry } from "../journal/values.ts";
import type { GoalInsert, PlanInsert } from "../plan/import-plans.ts";
import type { CriterionDraft, PathwayDocument } from "../pathway/document.ts";
import {
	errorText,
	parseImport,
	type ImportDocument,
} from "../pathway/import.ts";
import {
	ENTRY_BATCH,
	planImport,
	SESSION_BATCH,
	type ExistingMovement,
	type ImportContext,
	type ImportStep,
	type PlanOptions,
	type PlanResult,
	type SlotPlan,
} from "../pathway/import-plan.ts";
import type { Criterion } from "../pathway/model.ts";
import type {
	MovementForExport,
	PathwayForExport,
} from "../pathway/transfer.ts";
import {
	localNoon,
	type ExerciseWrite,
	type ExistingMovementSetting,
	type SessionInsert,
} from "./records-plan.ts";

const TODAY = "2026-12-05";
const NOW = "2026-12-05T10:00:00.000Z";

// The account ---------------------------------------------------------------------------------------

type Pathway = Omit<PathwayForExport, "transitions"> & {
	id: string;
	transitions: (PathwayForExport["transitions"][number] & {
		from_stage_id: string | null;
	})[];
};

type Account = {
	userId: string;
	indicators: (Indicator & { plan_id?: string | null })[];
	entries: Entry[];
	movements: (ExistingMovement & Omit<MovementForExport, "name">)[];
	settings: ExistingMovementSetting[];
	programs: {
		id: string;
		name: string;
		created_at: string;
		archived_at: string | null;
		plan_id?: string | null;
		days: {
			id: string;
			name: string;
			position: number;
			cadence: "free" | "per_day" | "per_week";
			cadence_count: number | null;
			min_gap_hours: number | null;
			execution_mode?: "guided" | "quick";
			slots: SlotPlan[];
		}[];
	}[];
	activeProgramId: string | null;
	pathways: Pathway[];
	sessions: {
		row: SessionInsert;
		exercises: (ExerciseWrite & { created_at: string })[];
	}[];
	plans: (PlanInsert & { created_at: string })[];
	goals: (GoalInsert & { created_at: string })[];
	activePlanId: string | null;
	/** A clock for created_at, so the order of the writes is kept */
	clock: number;
};

const LIBRARY: Account["movements"] = [
	{
		id: "lib-1",
		name: "Mouvement de bibliothèque",
		aliases: ["Alias 1"],
		owner_id: null,
		measure: "reps",
		load_type: "external",
		unilateral: false,
		increment_kg: null,
		notes: null,
	},
	{
		id: "lib-2",
		name: "Autre mouvement",
		aliases: [],
		owner_id: null,
		measure: "duration",
		load_type: "none",
		unilateral: false,
		increment_kg: null,
		notes: null,
	},
];

function emptyAccount(userId = "user-2"): Account {
	return {
		userId,
		indicators: [],
		entries: [],
		movements: structuredClone(LIBRARY),
		settings: [],
		programs: [],
		activeProgramId: null,
		pathways: [],
		sessions: [],
		plans: [],
		goals: [],
		activePlanId: null,
		clock: 0,
	};
}

function ids(prefix = "id") {
	let n = 0;
	return () => `${prefix}-${(n += 1)}`;
}

const tick = (account: Account) =>
	new Date(
		Date.UTC(2026, 11, 5, 10) + (account.clock += 1) * 1000,
	).toISOString();

function contextOf(account: Account): ImportContext {
	return {
		userId: account.userId,
		indicators: account.indicators,
		movements: account.movements.map((m) => ({
			id: m.id,
			name: m.name,
			aliases: m.aliases,
			owner_id: m.owner_id,
		})),
		programs: account.programs.map((program) => ({
			id: program.id,
			name: program.name,
			created_at: program.created_at,
			plan_id: program.plan_id,
			program_days: program.days.map((day) => ({
				...day,
				slots: [{ count: day.slots.length }],
			})),
		})),
		pathways: account.pathways,
		entries: account.entries,
		movementSettings: account.settings,
		sessions: account.sessions.map((session) => ({
			id: session.row.id,
			date_session: session.row.date_session,
			label: session.row.label,
			program_day_id: session.row.program_day_id,
			logged_exercises: session.exercises.map((e) => ({
				movement_id: e.movement_id,
				created_at: e.created_at,
			})),
		})),
		plans: account.plans,
		goals: account.goals,
		activePlanId: account.activePlanId,
	};
}

// What save_pathway leaves in the tables for a document
function savedPathway(
	id: string,
	document: PathwayDocument,
	before: Pathway | undefined,
	position: number,
): Pathway {
	const row = (
		c: CriterionDraft,
		stageId: string | null,
		at: number,
	): Criterion => ({
		...c,
		stage_id: stageId,
		position: at,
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
		position: before?.position ?? position,
		archived_at: before?.archived_at ?? null,
		plan_id: before?.plan_id ?? null,
		baseline_from: document.baseline_from,
		baseline_to: document.baseline_to,
		stages: document.stages.map((stage, i) => ({
			id: stage.id,
			position: i + 1,
			name: stage.name,
			expected_days: stage.expected_days,
			note: stage.note,
			day_ids: [...stage.program_day_ids],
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
	};
}

const allDays = (account: Account) =>
	account.programs.flatMap((program) => program.days);

// A stand-in for the database: applies the steps of a plan as the writes would
function apply(source: Account, steps: ImportStep[]): Account {
	const account = structuredClone(source);
	for (const step of steps) {
		switch (step.kind) {
			case "indicator":
				account.indicators.push({ ...step.row } as Indicator);
				break;
			case "indicator_condition":
				for (const indicator of account.indicators) {
					if (indicator.id === step.id) Object.assign(indicator, step.changes);
				}
				break;
			case "indicator_help":
				for (const indicator of account.indicators) {
					if (indicator.id === step.id && indicator.help == null) {
						indicator.help = step.help;
					}
				}
				break;
			case "movement":
				account.movements.push({ ...step.row, aliases: [] });
				break;
			case "movement_settings":
				for (const row of step.rows) {
					assert.equal(
						account.settings.some((s) => s.movement_id === row.movement_id),
						false,
						"a setting is written once",
					);
					account.settings.push({ ...row });
				}
				break;
			case "program":
				account.programs.push({
					...step.row,
					created_at: tick(account),
					days: [],
				});
				break;
			case "day": {
				const program = account.programs.find(
					(p) => p.id === step.row.program_id,
				);
				program?.days.push({ ...step.row, slots: [] });
				break;
			}
			case "cadence":
				for (const day of allDays(account)) {
					if (day.id === step.dayId) Object.assign(day, step);
				}
				break;
			case "mode":
				for (const day of allDays(account)) {
					if (day.id === step.dayId) day.execution_mode = step.mode;
				}
				break;
			case "slots":
				for (const day of allDays(account)) {
					if (day.id === step.dayId) day.slots = structuredClone(step.slots);
				}
				break;
			case "pathway": {
				const before = account.pathways.find((p) => p.id === step.id);
				const saved = savedPathway(
					step.id,
					step.document,
					before,
					account.pathways.length,
				);
				if (step.archived) saved.archived_at = NOW;
				for (const c of saved.criteria) {
					c.confirmed_on =
						step.confirmations.find((x) => x.criterionId === c.id)
							?.confirmedOn ?? c.confirmed_on;
				}
				account.pathways = [
					...account.pathways.filter((p) => p.id !== step.id),
					saved,
				];
				break;
			}
			case "pathway_reminders":
				for (const row of step.rows) {
					const pathway = account.pathways.find((p) => p.id === row.pathway_id);
					assert.ok(pathway, "a reminder goes to a pathway already written");
					pathway.reminders = [...(pathway.reminders ?? []), row];
				}
				break;
			case "history": {
				const pathway = account.pathways.find((p) => p.id === step.pathwayId);
				assert.ok(pathway);
				for (const transition of step.transitions) {
					// The database's rule: a transition goes to a stage of its pathway, but for a finish
					assert.ok(
						transition.kind === "finish" ||
							pathway.stages.some((s) => s.id === transition.to_stage_id),
						"a transition goes to a stage of its pathway",
					);
					pathway.transitions.push({
						...transition,
						to_stage_name:
							pathway.stages.find((s) => s.id === transition.to_stage_id)
								?.name ?? null,
						created_at: tick(account),
					});
				}
				break;
			}
			case "entries":
				assert.ok(step.rows.length <= ENTRY_BATCH);
				for (const row of step.rows) {
					account.entries = [
						...account.entries.filter(
							(e) =>
								e.indicator_id !== row.indicator_id ||
								e.entry_date !== row.entry_date,
						),
						{ ...row },
					];
				}
				break;
			case "plan":
				account.plans.push({ ...step.row, created_at: tick(account) });
				break;
			case "plan_links":
				for (const link of step.links) {
					const rows: { id: string; plan_id?: string | null }[] =
						account[link.table];
					const row = rows.find((item) => item.id === link.id);
					assert.ok(row, "a link goes to an item of the account");
					row.plan_id = link.plan_id;
				}
				break;
			case "goals":
				for (const row of step.rows) {
					account.goals.push({
						...row,
						created_at: row.created_at ?? tick(account),
					});
				}
				break;
			case "active_plan":
				account.activePlanId = step.planId;
				break;
			case "sessions":
				assert.ok(step.sessions.length <= SESSION_BATCH);
				for (const write of step.sessions) {
					if (write.row) {
						account.sessions.push({ row: { ...write.row }, exercises: [] });
					}
					for (const exercise of write.exercises) {
						const session = account.sessions.find(
							(s) => s.row.id === exercise.session_id,
						);
						assert.ok(session, "an exercise goes to a session of the account");
						session.exercises.push({ ...exercise, created_at: tick(account) });
					}
				}
				break;
		}
	}
	return account;
}

// The export of the account, as the export screen builds it from the database's rows
function exportOf(account: Account) {
	const name = (id: string | null) =>
		id
			? { name: account.movements.find((m) => m.id === id)?.name ?? "?" }
			: null;
	const days = new Map(
		account.programs.flatMap((program) =>
			program.days.map((day) => [day.id, { day, program }] as const),
		),
	);
	const programs: ExportProgram[] = account.programs.map((program) => ({
		id: program.id,
		name: program.name,
		archived_at: program.archived_at,
		plan_id: program.plan_id,
		program_days: program.days.map((day) => ({
			...day,
			slots: day.slots.map((slot, i) => ({
				position: i + 1,
				is_key_lift: slot.settings.is_key_lift,
				superset_group: slot.superset_group,
				progression_rule: slot.settings.progression_rule,
				rest_seconds: slot.settings.rest_seconds,
				rest_per_side: slot.settings.rest_per_side,
				tempo: slot.settings.tempo || null,
				note: slot.settings.note || null,
				cues: slot.settings.cues,
				effort_cap: slot.settings.effort_cap,
				tolerance: slot.settings.tolerance ?? null,
				finisher_kind: slot.settings.finisher_kind,
				finisher_count: slot.settings.finisher_count,
				finisher_load_step: slot.settings.finisher_load_step,
				finisher_rest_seconds: slot.settings.finisher_rest_seconds,
				movement: name(slot.movement_id),
				finisher_movement: name(slot.settings.finisher_movement_id),
				alternatives: slot.alternatives.map((a, n) => ({
					position: n + 1,
					reason: a.reason,
					movement: name(a.movement_id),
				})),
				set_prescriptions: slot.sets.map((set, n) => ({
					...set,
					position: n + 1,
				})),
			})),
		})),
	}));
	const sessions: ExportSession[] = account.sessions.map((session) => {
		const day = session.row.program_day_id
			? days.get(session.row.program_day_id)
			: undefined;
		return {
			...session.row,
			program_day: day
				? { name: day.day.name, program: { name: day.program.name } }
				: null,
			logged_exercises: session.exercises.map((exercise) => ({
				created_at: exercise.created_at,
				comment: exercise.comment,
				effort: exercise.effort ?? null,
				feel: exercise.feel ?? null,
				movement: name(exercise.movement_id),
				logged_sets: exercise.sets.map((set, n) => ({
					...set,
					set_order: n + 1,
				})),
			})),
		};
	});
	const data = buildExport({
		exportedAt: new Date(NOW),
		indicators: account.indicators,
		entries: account.entries,
		programs,
		activeProgramId: account.activeProgramId,
		sessions,
		movements: account.movements.filter((m) => m.owner_id !== null),
		movementSettings: account.settings.map((setting) => ({
			...setting,
			movement: name(setting.movement_id),
		})),
		pathways: account.pathways,
		plans: account.plans,
		goals: account.goals,
		activePlanId: account.activePlanId,
	});
	// Read back as the import reads a file
	return JSON.parse(JSON.stringify(data));
}

function parsed(data: unknown): ImportDocument {
	const result = parseImport(JSON.stringify(data));
	if (!result.ok) assert.fail(result.errors.map(errorText).join("\n"));
	return result.document;
}

function planned(result: PlanResult) {
	if (!result.ok) assert.fail(result.errors.map(errorText).join("\n"));
	return result;
}

const options = (
	prefix: string,
	more: Partial<PlanOptions> = {},
): PlanOptions => ({
	today: TODAY,
	now: NOW,
	newId: ids(prefix),
	// A restore: the pathways carry on where the file left them
	history: "apply",
	...more,
});

const plan = (
	data: unknown,
	account: Account,
	prefix: string,
	more: Partial<PlanOptions> = {},
) =>
	planned(planImport(parsed(data), contextOf(account), options(prefix, more)));

// A file with every part of the export, written for the import
const SEED = {
	format: "hero-app.export",
	version: 2,
	plans: [
		{
			name: "Plan A",
			note: "Note du plan",
			active: true,
			goals: [
				{
					title: "Objectif A",
					horizon: "short",
					target: {
						kind: "indicator",
						indicator: "Indicateur A",
						aggregate: "average",
						comparator: "lte",
						threshold: 3,
						window_days: 7,
						min_entries: 3,
					},
				},
				{
					title: "Objectif B",
					horizon: "medium",
					target_date: "2027-03-01",
					target: { kind: "stage", pathway: "Parcours A", stage: "Étape 3" },
				},
				{
					title: "Objectif C",
					horizon: "long",
					note: "Note",
					achieved_at: "2026-12-01T10:00:00.000Z",
				},
				{
					title: "Objectif D",
					horizon: "short",
					target: {
						kind: "sessions",
						measure: "sessions",
						count_min: 12,
						window_days: 28,
						day: { program: "Programme A", day: "Jour 1" },
					},
				},
			],
		},
		{ name: "Plan B", archived: true },
	],
	indicators: [
		{
			name: "Indicateur A",
			type: "scale",
			min: 0,
			max: 10,
			pinned: true,
			plan: "Plan A",
		},
		{
			name: "Indicateur B",
			type: "number",
			unit: "h",
			cadence: "weekly",
			ask_from: "2026-11-02",
			ask_until: "2026-12-27",
		},
		{ name: "Indicateur C", type: "yes_no", help: "Aide de l’indicateur C" },
		{
			name: "Indicateur D",
			type: "choice",
			choices: ["Choix 1", "Choix 2"],
			ask_on_session_day: true,
		},
	],
	journal: [
		{
			date: "2026-11-30",
			values: {
				"Indicateur A": 4,
				"Indicateur B": 7.5,
				"Indicateur C": true,
				"Indicateur D": "Choix 2",
			},
		},
		{
			date: "2026-12-01",
			values: { "Indicateur A": 6, "Indicateur C": false },
		},
	],
	movements: [{ name: "Mouvement A", load_type: "bodyweight_plus" }],
	movement_settings: [
		{
			movement: "Mouvement de bibliothèque",
			unilateral: true,
			increment_kg: 2.5,
		},
	],
	programs: [
		{
			name: "Programme A",
			plan: "Plan A",
			active: true,
			days: [
				{
					name: "Jour 1",
					cadence: { kind: "per_week", count: 2 },
					slots: [
						{ movement: "Mouvement A", sets: [{ rep_min: 6, rep_max: 8 }] },
						{ movement: "Alias 1", key_lift: true },
					],
				},
				{
					name: "Jour 2",
					mode: "quick",
					slots: [
						{
							movement: "Mouvement A",
							cues: { setup: "Position A", stop_rule: "Arrêt A" },
							effort_cap: 4,
							tolerance: {
								pain_max: 3,
								recovery_minutes: 30,
								next_day: true,
								consequence: "Conséquence A",
							},
							sets: [
								{ rep_min: 5, rep_max: 5, hold_seconds: 5 },
								{ rep_min: 5, rep_max: 5, hold_seconds: 5, distance_m: 20 },
							],
						},
					],
				},
			],
		},
	],
	pathways: [
		{
			name: "Parcours A",
			plan: "Plan A",
			stages: [
				{
					name: "Étape 1",
					days: [{ program: "Programme A", day: "Jour 1" }],
					criteria: [{ kind: "min_days", count_min: 7 }],
				},
				{ name: "Étape 2" },
				{ name: "Étape 3" },
			],
			history: [
				{ kind: "start", stage: "Étape 1", effective_on: "2026-11-01" },
				{ kind: "advance", stage: "Étape 2", effective_on: "2026-11-10" },
				{ kind: "advance", stage: "Étape 2", effective_on: "2026-11-11" },
				{ kind: "retreat", stage: "Étape 1", effective_on: "2026-11-20" },
				{ kind: "jump", stage: "Étape 3", effective_on: "2026-11-25" },
			],
			reminders: [
				{ after_days: 13, label: "Rappel A", done_on: "2026-11-15" },
				{ after_days: 41, label: "Rappel B", note: "Note du rappel B." },
			],
		},
	],
	sessions: [
		{
			date: "2026-11-30",
			date_time: "2026-11-30T07:00:00.000Z",
			started_at: "2026-11-30T07:00:00.000Z",
			ended_at: "2026-11-30T07:50:00.000Z",
			label: "Jour 1",
			program: "Programme A",
			program_day: "Jour 1",
			body_weight_kg: 80,
			comment: "Commentaire",
			done: true,
			exercises: [
				{
					movement: "Mouvement A",
					comment: "Note",
					sets: [
						{ type: "warmup", load_kg: 0, reps: 10 },
						{
							type: "working",
							load_kg: 20,
							reps: 8,
							completed_at: "2026-11-30T07:10:00.000Z",
							target: { load_kg: 20, rep_min: 6, rep_max: 8, reason: "repeat" },
						},
					],
				},
				{
					movement: "Autre mouvement",
					sets: [{ load_kg: 0, duration_seconds: 45, side: "left" }],
				},
			],
		},
		// Two sessions of the same day, told apart by their time
		{
			date: "2026-12-01",
			date_time: "2026-12-01T07:00:00.000Z",
			label: "Jour 2",
			program: "Programme A",
			program_day: "Jour 2",
			done: true,
			exercises: [
				{
					movement: "Mouvement A",
					effort: 3,
					feel: { level: "pain", pain: 2, note: "Note A" },
					sets: [
						{
							load_kg: 22,
							reps: 8,
							hold_seconds: 5,
							distance_m: 10,
							effort: 3,
						},
					],
				},
			],
		},
		{
			date: "2026-12-01",
			date_time: "2026-12-01T17:00:00.000Z",
			label: "Jour 2",
			program: "Programme A",
			program_day: "Jour 2",
			exercises: [
				{ movement: "Mouvement A", sets: [{ load_kg: 24, reps: 6 }] },
			],
		},
		// Not linked to a day
		{
			date: "2026-12-02",
			date_time: "2026-12-02T08:00:00.000Z",
			label: "Libre",
		},
	],
};

// The account the export comes from: the seed imported, then a stage with history deleted
function sourceAccount(): Account {
	const account = apply(
		emptyAccount("user-1"),
		plan(SEED, emptyAccount("user-1"), "src").steps,
	);
	account.activeProgramId = account.programs[0].id;
	const pathway = account.pathways[0];
	const deleted = pathway.stages.find((s) => s.name === "Étape 2");
	assert.ok(deleted);
	pathway.stages = pathway.stages.filter((s) => s !== deleted);
	// What the database does: the transitions lose the link, keep the name
	for (const transition of pathway.transitions) {
		if (transition.to_stage_id === deleted.id) transition.to_stage_id = null;
	}
	return account;
}

// Tests ---------------------------------------------------------------------------------------------

test("the export carries what makes it read back: exact times, settings, deleted stages", () => {
	const data = exportOf(sourceAccount());
	assert.equal(data.version, 4);
	assert.deepEqual(data.movement_settings, [
		{
			movement: "Mouvement de bibliothèque",
			unilateral: true,
			increment_kg: 2.5,
		},
	]);
	assert.deepEqual(
		data.pathways[0].history.map(
			(t: { stage: string; stage_deleted?: true }) => [
				t.stage,
				t.stage_deleted ?? false,
			],
		),
		[
			["Étape 1", false],
			["Étape 2", true],
			["Étape 2", true],
			["Étape 1", false],
			["Étape 3", false],
		],
	);
	assert.equal(data.sessions[0].date_time, "2026-11-30T07:00:00.000Z");
	assert.equal(
		data.sessions[0].exercises[0].sets[1].completed_at,
		"2026-11-30T07:10:00.000Z",
	);
});

test("a full export imported into the account it came from writes nothing", () => {
	const source = sourceAccount();
	const again = plan(exportOf(source), source, "again");
	assert.deepEqual(again.steps, []);
	assert.equal(again.summary.journal.unchanged, 6);
	assert.equal(again.summary.sessions.existing, 4);
	assert.equal(again.summary.movementSettings.existing, 1);
	// Its days and its history are those of the file: nothing to warn about
	assert.deepEqual(again.warnings, []);
});

test("a full export imported into an empty account restores everything, then nothing more", () => {
	const source = sourceAccount();
	const data = exportOf(source);
	const first = plan(data, emptyAccount(), "copy");
	assert.deepEqual(first.summary.journal, {
		written: 6,
		replaced: 0,
		unchanged: 0,
		kept: 0,
		conflicts: 0,
		rejected: [],
	});
	assert.deepEqual(first.summary.sessions, {
		created: 4,
		completed: 0,
		existing: 0,
		exercises: 4,
	});
	assert.deepEqual(first.summary.movementSettings, { created: 1, existing: 0 });
	assert.ok(
		first.warnings.includes(
			"Historique de « Parcours A » : 2 passages vers une étape supprimée (« Étape 2 ») ne sont pas repris.",
		),
	);

	const copy = apply(emptyAccount(), first.steps);
	// An indicator's help goes out and comes back with it
	assert.equal(data.indicators[2].help, "Aide de l’indicateur C");
	assert.equal(
		copy.indicators.find((i) => i.name === "Indicateur C")?.help,
		"Aide de l’indicateur C",
	);
	assert.equal(data.indicators[0].help, undefined);
	// A period, the session days and a pathway's reminders go out and come back too
	assert.equal(data.indicators[1].ask_from, "2026-11-02");
	assert.equal(data.indicators[1].ask_until, "2026-12-27");
	assert.equal(data.indicators[3].ask_on_session_day, true);
	assert.equal(data.indicators[0].ask_on_session_day, undefined);
	assert.deepEqual(data.pathways[0].reminders, [
		{ after_days: 13, label: "Rappel A", done_on: "2026-11-15" },
		{ after_days: 41, label: "Rappel B", note: "Note du rappel B." },
	]);
	assert.equal(
		copy.indicators.find((i) => i.name === "Indicateur D")?.ask_on_session_day,
		true,
	);
	const back = exportOf(copy);
	// The same file, but for the transitions to the deleted stage
	const expected = structuredClone(data);
	expected.pathways[0].history = expected.pathways[0].history.filter(
		(t: { stage_deleted?: boolean }) => !t.stage_deleted,
	);
	// The active program is offered after the import, never changed by it
	delete expected.programs[0].active;
	assert.deepEqual(back, expected);

	// The transition after the deleted stage comes from no stage, as in the source account
	const transitions = copy.pathways[0].transitions;
	assert.deepEqual(
		transitions.map((t) => [t.kind, t.from_stage_id === null]),
		[
			["start", true],
			["retreat", true],
			["jump", false],
		],
	);
	// The current stage is the source's
	assert.equal(transitions[transitions.length - 1].to_stage_name, "Étape 3");
	// A session is linked to the day of the same names; the other one to none
	const day1 = copy.programs[0].days.find((d) => d.name === "Jour 1");
	assert.equal(copy.sessions[0].row.program_day_id, day1?.id);
	assert.equal(copy.sessions[3].row.program_day_id, null);
	assert.equal(copy.sessions[0].row.body_weight, 80);
	assert.equal(copy.sessions[3].row.body_weight, 0);
	assert.equal(copy.sessions[3].row.is_done, false);

	// Imported twice: nothing new
	const twice = plan(data, copy, "twice");
	assert.deepEqual(twice.steps, []);
	assert.deepEqual(twice.warnings, []);
});

test("a run cut short is completed by importing the same file again", () => {
	const data = exportOf(sourceAccount());
	const first = plan(data, emptyAccount(), "cut");
	// The run stops inside the sessions step: the sessions are written, one exercise of the first
	const index = first.steps.findIndex((step) => step.kind === "sessions");
	const step = first.steps[index];
	assert.ok(step.kind === "sessions");
	const partial: ImportStep = {
		...step,
		sessions: step.sessions.map((write, i) => ({
			...write,
			exercises: i === 0 ? write.exercises.slice(0, 1) : [],
		})),
	};
	const cut = apply(emptyAccount(), [...first.steps.slice(0, index), partial]);
	const resumed = plan(data, cut, "resume");
	assert.deepEqual(
		resumed.steps.map((s) => s.kind),
		["sessions"],
	);
	assert.deepEqual(resumed.summary.sessions, {
		created: 0,
		completed: 3,
		existing: 1,
		exercises: 3,
	});
	const done = apply(cut, resumed.steps);
	assert.deepEqual(exportOf(done).sessions, data.sessions);
	assert.deepEqual(plan(data, done, "after").steps, []);
});

test("a file of version 1 still reads: sessions by their day, an unknown stage of an export left out", () => {
	const source = sourceAccount();
	const data = exportOf(source);
	const old = structuredClone(data);
	old.version = 1;
	delete old.movement_settings;
	for (const pathway of old.pathways) {
		for (const transition of pathway.history ?? [])
			delete transition.stage_deleted;
	}
	for (const session of old.sessions) {
		delete session.date_time;
		delete session.started_at;
		delete session.ended_at;
		for (const exercise of session.exercises ?? []) {
			for (const set of exercise.sets) delete set.completed_at;
		}
	}
	const first = plan(old, emptyAccount(), "v1");
	assert.equal(first.summary.sessions.created, 4);
	assert.equal(first.summary.movementSettings.created, 0);
	assert.ok(
		first.warnings.some((w) =>
			w.startsWith("Historique de « Parcours A » : 2 passages"),
		),
	);
	const copy = apply(emptyAccount(), first.steps);
	// Without its time, a session is placed at noon of its day
	assert.deepEqual(
		copy.sessions.map((session) => session.row.date_session),
		old.sessions.map((session: { date: string }) => localNoon(session.date)),
	);
	// Again: the two sessions of the same day are found by their day, label and program day
	const again = plan(old, copy, "v1-again");
	assert.deepEqual(again.steps, []);
	assert.equal(again.summary.sessions.existing, 4);
});

test("a stage that matches nothing in a file written by hand is still an error", () => {
	const result = planImport(
		parsed({
			format: "hero-app.pathway",
			version: 2,
			pathways: [
				{
					name: "Parcours A",
					stages: [{ name: "Étape 1" }],
					history: [
						{ kind: "start", stage: "Étape 1", effective_on: "2026-11-01" },
						{ kind: "advance", stage: "Étape 9", effective_on: "2026-11-02" },
					],
				},
			],
		}),
		contextOf(emptyAccount()),
		options("hand"),
	);
	assert.equal(result.ok, false);
	assert.deepEqual(!result.ok && result.errors.map(errorText), [
		"pathways[0].history[1].stage : étape inconnue « Étape 9 » dans « Parcours A »",
	]);
});

test("a transition marked as going to a deleted stage is left out even when a stage has its name", () => {
	const result = plan(
		{
			format: "hero-app.pathway",
			version: 2,
			pathways: [
				{
					name: "Parcours A",
					stages: [{ name: "Étape 1" }, { name: "Étape 2" }],
					history: [
						{ kind: "start", stage: "Étape 1", effective_on: "2026-11-01" },
						{
							kind: "advance",
							stage: "Étape 2",
							stage_deleted: true,
							effective_on: "2026-11-02",
						},
					],
				},
			],
		},
		emptyAccount(),
		"marked",
	);
	const history = result.steps.find((s) => s.kind === "history");
	assert.ok(history?.kind === "history");
	assert.equal(history.transitions.length, 1);
	// The current stage was the deleted one: the warning says where the pathway will stand
	assert.ok(
		result.warnings.includes(
			"Historique de « Parcours A » : 1 passage vers une étape supprimée (« Étape 2 ») n’est pas repris. Son étape actuelle était « Étape 2 », supprimée : après l’import, il sera à l’étape « Étape 1 ».",
		),
	);
});

test("journal values: identical skipped, different kept or replaced as chosen, refused with a reason", () => {
	const account = apply(
		emptyAccount(),
		plan({ ...SEED, journal: [], sessions: [] }, emptyAccount(), "base").steps,
	);
	const a = account.indicators.find((i) => i.name === "Indicateur A");
	const b = account.indicators.find((i) => i.name === "Indicateur B");
	assert.ok(a && b);
	account.entries = [
		// Same value
		{
			indicator_id: a.id,
			entry_date: "2026-11-30",
			value_number: 4,
			value_text: null,
		},
		// Another value
		{
			indicator_id: a.id,
			entry_date: "2026-12-01",
			value_number: 2,
			value_text: null,
		},
	];
	const file = {
		format: "hero-app.export",
		version: 2,
		journal: [
			{ date: "2026-11-30", values: { "indicateur a": 4 } },
			{ date: "2026-12-01", values: { "Indicateur A": 6 } },
			// A weekly value goes on its Monday
			{ date: "2026-12-03", values: { "Indicateur B": 7 } },
			// Out of bounds, and a day to come
			{ date: "2026-12-02", values: { "Indicateur A": 12 } },
			{ date: "2026-12-09", values: { "Indicateur A": 3 } },
		],
	};
	const keep = plan(file, account, "keep");
	assert.deepEqual(
		{ ...keep.summary.journal, rejected: keep.summary.journal.rejected.length },
		{
			written: 1,
			replaced: 0,
			unchanged: 1,
			kept: 1,
			conflicts: 1,
			rejected: 2,
		},
	);
	assert.deepEqual(keep.summary.journal.rejected, [
		{
			date: "2026-12-02",
			indicator: "Indicateur A",
			value: "12",
			reason: "La valeur maximale est 10.",
		},
		{
			date: "2026-12-09",
			indicator: "Indicateur A",
			value: "3",
			reason: "Jour à venir : rien n’est importé pour ce jour.",
		},
	]);
	const entries = keep.steps.find((s) => s.kind === "entries");
	assert.ok(entries?.kind === "entries");
	assert.deepEqual(entries.rows, [
		{
			indicator_id: b.id,
			entry_date: mondayOf("2026-12-03"),
			value_number: 7,
			value_text: null,
		},
	]);

	const replace = plan(file, account, "replace", { policy: "replace" });
	assert.equal(replace.summary.journal.written, 2);
	assert.equal(replace.summary.journal.replaced, 1);
	assert.equal(replace.summary.journal.conflicts, 1);

	// A name that points nowhere is an error of the file
	const unknown = planImport(
		parsed({
			format: "hero-app.export",
			version: 2,
			journal: [{ date: "2026-12-01", values: { "Indicateur Z": 1 } }],
		}),
		contextOf(account),
		options("unknown"),
	);
	assert.deepEqual(!unknown.ok && unknown.errors.map(errorText), [
		"journal[0].values.Indicateur Z : indicateur inconnu « Indicateur Z » : ni dans ce fichier, ni dans ton journal",
	]);
});

test("a session whose program day is not in the account is kept, linked to no day", () => {
	const doc = {
		format: "hero-app.export",
		version: 2,
		sessions: [
			{
				date: "2026-12-01",
				date_time: "2026-12-01T07:00:00.000Z",
				label: "Jour 9",
				program: "Programme Z",
				program_day: "Jour 9",
				done: true,
				exercises: [
					{
						movement: "Mouvement de bibliothèque",
						sets: [{ load_kg: 10, reps: 5 }],
					},
					// No set: save_exercise needs one
					{ movement: "Mouvement de bibliothèque" },
				],
			},
		],
	};
	const result = plan(doc, emptyAccount(), "unlinked");
	const step = result.steps[0];
	assert.ok(step.kind === "sessions");
	assert.equal(step.sessions[0].row?.program_day_id, null);
	assert.equal(step.sessions[0].row?.label, "Jour 9");
	assert.equal(step.sessions[0].exercises.length, 1);
	assert.deepEqual(result.warnings, [
		"1 séance garde son nom mais n’est liée à aucun jour de programme : « Programme Z · Jour 9 » n’existe pas dans ton compte.",
		"1 exercice sans série n’est pas repris.",
	]);
	// Imported again: nothing is written, so no exercise is left out
	const again = plan(
		doc,
		apply(emptyAccount(), result.steps),
		"unlinked-again",
	);
	assert.deepEqual(again.steps, []);
	assert.ok(!again.warnings.some((warning) => warning.includes("sans série")));
});

test("a movement of a session that points nowhere is an error with its path", () => {
	const result = planImport(
		parsed({
			format: "hero-app.export",
			version: 2,
			sessions: [
				{
					date: "2026-12-01",
					exercises: [
						{ movement: "Mouvement Z", sets: [{ load_kg: 1, reps: 1 }] },
					],
				},
			],
		}),
		contextOf(emptyAccount()),
		options("bad"),
	);
	assert.deepEqual(!result.ok && result.errors.map(errorText), [
		"sessions[0].exercises[0].movement : mouvement inconnu « Mouvement Z » : ni dans tes mouvements, ni dans la bibliothèque. Déclare-le dans « movements » pour le créer.",
	]);
});

test("settings of library movements: one the account has is kept, an unknown movement left out", () => {
	const account = emptyAccount();
	account.settings = [
		{
			movement_id: "lib-1",
			unilateral: false,
			increment_kg: null,
			load_type: null,
		},
	];
	const result = plan(
		{
			format: "hero-app.export",
			version: 2,
			movement_settings: [
				{ movement: "Alias 1", unilateral: true },
				{ movement: "Autre mouvement", increment_kg: 5 },
				{ movement: "Mouvement Z", unilateral: true },
			],
		},
		account,
		"settings",
	);
	const step = result.steps[0];
	assert.ok(step.kind === "movement_settings");
	assert.deepEqual(step.rows, [
		{
			user_id: "user-2",
			movement_id: "lib-2",
			unilateral: null,
			increment_kg: 5,
			load_type: null,
		},
	]);
	assert.deepEqual(result.warnings, [
		"Réglages de mouvements non repris, ce mouvement n’est pas dans la bibliothèque : « Mouvement Z ».",
		"Réglages de mouvements déjà présents dans ton compte, gardés tels quels : « Alias 1 ».",
	]);
});

test("many sessions and values are written in batches", () => {
	const sessions = Array.from({ length: 25 }, (_, i) => ({
		date: "2026-11-01",
		date_time: new Date(Date.UTC(2026, 10, 1, 6, i)).toISOString(),
		exercises: [
			{
				movement: "Mouvement de bibliothèque",
				sets: [{ load_kg: i, reps: 5 }],
			},
		],
	}));
	const journal = Array.from({ length: 1100 }, (_, i) => ({
		date: new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10),
		values: { "Indicateur A": i % 11 },
	}));
	const result = plan(
		{
			format: "hero-app.export",
			version: 2,
			indicators: [{ name: "Indicateur A", type: "scale" }],
			journal,
			sessions,
		},
		emptyAccount(),
		"many",
	);
	assert.deepEqual(
		result.steps.map((s) => s.label),
		[
			"Indicateur « Indicateur A »",
			"Journal : valeurs 1 à 500 sur 1100",
			"Journal : valeurs 501 à 1000 sur 1100",
			"Journal : valeurs 1001 à 1100 sur 1100",
			"Séances 1 à 10 sur 25",
			"Séances 11 à 20 sur 25",
			"Séances 21 à 25 sur 25",
		],
	);
});

test("a history other than the pathway's is left out with a warning", () => {
	const account = apply(emptyAccount(), plan(SEED, emptyAccount(), "h").steps);
	const file = structuredClone(SEED);
	file.pathways[0].history.push({
		kind: "advance",
		stage: "Étape 1",
		effective_on: "2026-11-28",
	});
	const result = plan(file, account, "h2");
	assert.deepEqual(result.steps, []);
	assert.deepEqual(result.warnings, [
		"L’historique du fichier n’est pas appliqué à « Parcours A » : ce parcours a déjà des passages.",
	]);
});

test("plans and goals are exported by name and read back into their plan", () => {
	const source = sourceAccount();
	const data = exportOf(source);
	// Each goal says when it was written; the rest is compared without it
	assert.ok(
		data.plans[0].goals.every(
			(goal: { created_at?: string }) => goal.created_at,
		),
	);
	const plans = structuredClone(data.plans);
	for (const goal of plans[0].goals) delete goal.created_at;
	assert.deepEqual(plans, [
		{
			name: "Plan A",
			note: "Note du plan",
			active: true,
			goals: [
				{
					title: "Objectif A",
					horizon: "short",
					target: {
						kind: "indicator",
						indicator: "Indicateur A",
						aggregate: "average",
						comparator: "lte",
						threshold: 3,
						window_days: 7,
						min_entries: 3,
					},
				},
				{
					title: "Objectif D",
					horizon: "short",
					target: {
						kind: "sessions",
						measure: "sessions",
						day: { program: "Programme A", day: "Jour 1" },
						count_min: 12,
						window_days: 28,
					},
				},
				{
					title: "Objectif B",
					horizon: "medium",
					target_date: "2027-03-01",
					target: { kind: "stage", pathway: "Parcours A", stage: "Étape 3" },
				},
				{
					title: "Objectif C",
					horizon: "long",
					note: "Note",
					achieved_at: "2026-12-01T10:00:00.000Z",
				},
			],
		},
		{ name: "Plan B", archived: true },
	]);
	assert.equal(data.indicators[0].plan, "Plan A");
	assert.equal(data.indicators[1].plan, undefined);
	assert.equal(data.programs[0].plan, "Plan A");
	assert.equal(data.pathways[0].plan, "Plan A");

	const copy = apply(emptyAccount(), plan(data, emptyAccount(), "copy").steps);
	const planA = copy.plans.find((row) => row.name === "Plan A");
	assert.ok(planA);
	assert.equal(copy.activePlanId, planA.id);
	assert.equal(
		copy.goals.find((goal) => goal.title === "Objectif D")?.created_at,
		source.goals.find((goal) => goal.title === "Objectif D")?.created_at,
	);
	assert.equal(copy.programs[0].plan_id, planA.id);
	assert.equal(copy.pathways[0].plan_id, planA.id);
	const stage = copy.goals.find((goal) => goal.title === "Objectif B");
	assert.deepEqual(stage?.target_config, {
		pathway_id: copy.pathways[0].id,
		stage_id: copy.pathways[0].stages.find((row) => row.name === "Étape 3")?.id,
	});
	assert.notEqual(
		copy.plans.find((row) => row.name === "Plan B")?.archived_at,
		null,
	);
});

test("a plan's name must be known, an item in another plan stays there, the plan followed is the account's", () => {
	const source = sourceAccount();
	const unknown = structuredClone(exportOf(source));
	unknown.programs[0].plan = "Plan Z";
	unknown.plans[0].goals[2].target.stage = "Étape Z";
	const result = planImport(
		parsed(unknown),
		contextOf(emptyAccount()),
		options("x"),
	);
	assert.equal(result.ok, false);
	assert.deepEqual(!result.ok && result.errors.map(errorText), [
		"programs[0].plan : plan inconnu « Plan Z » : ni dans ce fichier, ni dans ton compte",
		"plans[0].goals[2].target.stage : étape inconnue « Étape Z » dans « Parcours A »",
	]);

	// The account follows another plan, and its program is in it
	const other = structuredClone(source);
	other.plans.push({
		id: "plan-other",
		owner_id: other.userId,
		name: "Plan C",
		note: null,
		position: 5,
		archived_at: null,
		created_at: NOW,
	});
	other.activePlanId = "plan-other";
	other.programs[0].plan_id = "plan-other";
	const again = plan(exportOf(source), other, "again");
	assert.deepEqual(again.steps, []);
	assert.deepEqual(again.warnings, [
		"« Programme A » est déjà dans un autre plan : il y reste.",
	]);

	// A plan followed in the file but archived in an account that follows none: not followed
	const archived = structuredClone(source);
	archived.activePlanId = null;
	const planA = archived.plans.find((row) => row.name === "Plan A");
	assert.ok(planA);
	planA.archived_at = NOW;
	const third = plan(exportOf(source), archived, "third");
	assert.deepEqual(third.steps, []);
	assert.deepEqual(third.warnings, [
		"« Plan A » est archivé dans ton compte : il n’est pas suivi.",
	]);

	// A goal whose indicator was deleted since is exported without its target, and still reads
	const deleted = structuredClone(source);
	deleted.indicators = deleted.indicators.filter(
		(row) => row.name !== "Indicateur A",
	);
	const data = exportOf(deleted);
	assert.equal(data.plans[0].goals[0].title, "Objectif A");
	assert.equal(data.plans[0].goals[0].target, undefined);
	parsed(data);
});

test("a « Routine express », its cues, holds, effort and feel are exported and read back", () => {
	const data = exportOf(sourceAccount());
	const day = data.programs[0].days[1];
	assert.equal(day.mode, "quick");
	assert.deepEqual(day.slots[0].cues, {
		setup: "Position A",
		stop_rule: "Arrêt A",
	});
	assert.equal(day.slots[0].effort_cap, 4);
	assert.deepEqual(day.slots[0].tolerance, {
		pain_max: 3,
		recovery_minutes: 30,
		next_day: true,
		consequence: "Conséquence A",
	});
	assert.deepEqual(day.slots[0].sets[1], {
		rep_min: 5,
		rep_max: 5,
		load_rule: "same",
		hold_seconds: 5,
		distance_m: 20,
	});
	assert.equal(
		data.programs[0].days[0].mode,
		undefined,
		"guided is the default",
	);
	const exercise = data.sessions[1].exercises[0];
	assert.equal(exercise.effort, 3);
	assert.deepEqual(exercise.feel, { level: "pain", pain: 2, note: "Note A" });
	assert.deepEqual(exercise.sets[0], {
		type: "working",
		load_kg: 22,
		reps: 8,
		hold_seconds: 5,
		distance_m: 10,
		effort: 3,
	});
});

test("an existing day run another way gets the file's mode", () => {
	const source = sourceAccount();
	const changed = structuredClone(source);
	const day = changed.programs[0].days.find((d) => d.name === "Jour 2");
	assert.ok(day);
	day.execution_mode = "guided";
	const again = plan(exportOf(source), changed, "mode");
	assert.deepEqual(
		again.steps.map((step) => step.kind),
		["mode"],
	);
	assert.deepEqual(
		plan(exportOf(source), apply(changed, again.steps), "x").steps,
		[],
	);
});

test("indicators asked after a day or a « oui », and a multiple choice, are exported and read back", () => {
	const file = {
		format: "hero-app.export",
		version: 2,
		indicators: [
			{ name: "Indicateur A", type: "yes_no" },
			{
				name: "Indicateur B",
				type: "scale",
				ask_after: { program: "Programme A", day: "Jour 1" },
			},
			{ name: "Indicateur C", type: "number", ask_if: "Indicateur A" },
			{
				name: "Indicateur D",
				type: "choice",
				choices: ["Choix 1", "Choix 2", "Choix 3"],
				multiple: true,
			},
		],
		journal: [
			{
				date: "2026-12-01",
				values: {
					"Indicateur A": true,
					"Indicateur C": 3,
					"Indicateur D": ["Choix 3", "Choix 1"],
				},
			},
		],
		programs: [{ name: "Programme A", days: [{ name: "Jour 1", slots: [] }] }],
	};
	const result = plan(file, emptyAccount(), "cond");
	const copy = apply(emptyAccount(), result.steps);
	const day = copy.programs[0].days[0];
	const byName = (name: string) =>
		copy.indicators.find((indicator) => indicator.name === name);
	assert.equal(byName("Indicateur B")?.ask_after_program_day_id, day.id);
	assert.equal(
		byName("Indicateur C")?.ask_if_indicator_id,
		byName("Indicateur A")?.id,
	);
	assert.equal(byName("Indicateur D")?.multiple, true);
	const values = copy.entries.find(
		(entry) => entry.indicator_id === byName("Indicateur D")?.id,
	);
	assert.deepEqual(values?.value_choices, ["Choix 1", "Choix 3"]);

	const data = exportOf(copy);
	const exported = new Map(
		data.indicators.map((item: { name: string }) => [item.name, item] as const),
	);
	assert.deepEqual(
		(exported.get("Indicateur B") as { ask_after?: unknown }).ask_after,
		{ program: "Programme A", day: "Jour 1" },
	);
	assert.equal(
		(exported.get("Indicateur C") as { ask_if?: unknown }).ask_if,
		"Indicateur A",
	);
	assert.deepEqual(data.journal[0].values["Indicateur D"], [
		"Choix 1",
		"Choix 3",
	]);
	// Read again into the account it came from: nothing to write
	assert.deepEqual(plan(data, copy, "cond-twice").steps, []);
	// An older file without these keys reads as before
	const older = plan(
		{
			...file,
			indicators: [{ name: "Indicateur A", type: "yes_no" }],
			journal: [],
			programs: [],
		},
		emptyAccount(),
		"older",
	);
	assert.equal(older.steps.length, 1);
});

test("a condition that points nowhere, or at an indicator that is not yes / no, is an error", () => {
	const base = { format: "hero-app.export", version: 2 };
	const unknown = planImport(
		parsed({
			...base,
			indicators: [
				{ name: "Indicateur B", type: "scale", ask_if: "Indicateur Z" },
			],
		}),
		contextOf(emptyAccount()),
		options("bad"),
	);
	assert.equal(unknown.ok, false);
	const notYesNo = planImport(
		parsed({
			...base,
			indicators: [
				{ name: "Indicateur A", type: "scale" },
				{ name: "Indicateur B", type: "scale", ask_if: "Indicateur A" },
			],
		}),
		contextOf(emptyAccount()),
		options("bad"),
	);
	assert.equal(notYesNo.ok, false);
	const multipleScale = parseImport(
		JSON.stringify({
			...base,
			indicators: [{ name: "Indicateur A", type: "scale", multiple: true }],
		}),
	);
	assert.equal(multipleScale.ok, false);
});
