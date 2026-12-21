import assert from "node:assert/strict";
import { test } from "node:test";

import { activeDays, type Stage, type Transition } from "./model.ts";
import { stageLinks, type PathwayInput } from "./overview.ts";
import { pathwayState, timeline } from "./position.ts";
import { dueReminders } from "./reminders.ts";
import {
	lengthText,
	movableStart,
	pathwaySizeText,
	pathwayToStart,
	placeText,
	referenceShift,
	resetMessage,
	stageDatesText,
	stageWord,
	startDates,
	startTransition,
} from "./start.ts";

const stage = (
	id: string,
	position: number,
	name: string,
	days: number | null,
): Stage => ({ id, position, name, expected_days: days });

const transition = (
	kind: Transition["kind"],
	to: string | null,
	day: string,
): Transition => ({
	id: `${kind}-${day}`,
	from_stage_id: null,
	to_stage_id: to,
	to_stage_name: null,
	kind,
	effective_on: day,
	created_at: `${day}T08:00:00Z`,
});

test("a stage is called as the user calls it", () => {
	assert.equal(
		stageWord([{ name: "Phase 1 : reprise" }, { name: "phase 2" }]),
		"phase",
	);
	assert.equal(stageWord([{ name: "Phase 1" }, { name: "Bilan" }]), "étape");
	assert.equal(stageWord([{ name: "Phaser" }]), "étape");
	assert.equal(stageWord([]), "étape");
});

test("the size of a pathway, its length only when every stage has one", () => {
	assert.equal(lengthText(1), "1 jour");
	assert.equal(lengthText(13), "13 jours");
	assert.equal(lengthText(21), "environ 3 semaines");
	assert.equal(
		pathwaySizeText([
			stage("a", 0, "Phase 1", 21),
			stage("b", 1, "Phase 2", 28),
		]),
		"2 phases · environ 7 semaines",
	);
	assert.equal(
		pathwaySizeText([stage("a", 0, "A", 21), stage("b", 1, "B", null)]),
		"2 étapes",
	);
	assert.equal(pathwaySizeText([stage("a", 0, "A", 5)]), "1 étape · 5 jours");
});

test("starting goes to the first stage by position, on the day picked", () => {
	const stages = [stage("b", 1, "B", null), stage("a", 0, "A", null)];
	const row = startTransition({ id: "p", stages }, "2026-06-03");
	assert.equal(row?.to_stage_id, "a");
	assert.equal(row?.kind, "start");
	assert.equal(row?.effective_on, "2026-06-03");
	assert.equal(startTransition({ id: "p", stages: [] }, "2026-06-03"), null);
});

test("the start only moves while it is the pathway's one transition", () => {
	const start = transition("start", "a", "2026-06-01");
	assert.equal(movableStart([start]), start);
	assert.equal(movableStart([]), null);
	assert.equal(
		movableStart([start, transition("advance", "b", "2026-06-10")]),
		null,
	);
});

test("nothing of a pathway is due before its start, nor once put back to it", () => {
	const today = "2026-06-10";
	const pathway: PathwayInput = {
		id: "p",
		name: "Parcours A",
		archived_at: null,
		baseline_from: null,
		baseline_to: null,
		stages: [{ ...stage("a", 0, "Étape 1", 21), day_ids: ["linked"] }],
		groups: [],
		criteria: [],
		transitions: [],
	};
	const day = (id: string, position: number) => ({
		id,
		name: id,
		position,
		cadence: "per_day" as const,
		cadence_count: 1,
		min_gap_hours: null,
	});
	const programs = [
		{ id: "x", name: "X", program_days: [day("linked", 0), day("own", 1)] },
	];
	const reminder = {
		id: "r",
		pathway_id: "p",
		after_days: 0,
		label: "Bilan",
		note: null,
		done_on: null,
	};
	const dueWith = (transitions: Transition[]) => {
		const links = stageLinks([{ ...pathway, transitions }], today);
		return {
			days: activeDays(programs, links.stageDays, links.states).map(
				(item) => item.id,
			),
			reminders: dueReminders([reminder], links.states[0].startedOn, today)
				.length,
		};
	};
	assert.deepEqual(dueWith([]), { days: ["own"], reminders: 0 });
	assert.deepEqual(dueWith([transition("start", "a", "2026-06-09")]), {
		days: ["linked", "own"],
		reminders: 1,
	});
});

test("where a pathway stands, and each stage's dates in one line", () => {
	const stages = [
		stage("a", 0, "Phase 1", 21),
		stage("b", 1, "Phase 2", 28),
		stage("c", 2, "Phase 3", null),
	];
	const place = (transitions: Transition[], today: string) =>
		placeText(stages, pathwayState("p", stages, transitions, today));
	const start = transition("start", "a", "2026-06-01");
	const advance = transition("advance", "b", "2026-06-20");

	assert.equal(place([], "2026-06-10"), "Pas encore commencé");
	assert.equal(place([start], "2026-06-01"), "Phase 1 sur 3 · semaine 1");
	assert.equal(place([start], "2026-06-07"), "Phase 1 sur 3 · semaine 1");
	assert.equal(place([start], "2026-06-08"), "Phase 1 sur 3 · semaine 2");
	assert.equal(
		place([start, advance], "2026-06-21"),
		"Phase 2 sur 3 · semaine 1",
	);
	assert.equal(
		place([start, transition("finish", null, "2026-06-21")], "2026-06-22"),
		"Terminé",
	);

	const day = (key: string) => key.slice(5);
	assert.deepEqual(
		timeline(stages, [start, advance], "2026-06-28").map((segment) =>
			stageDatesText(segment, day),
		),
		["06-01 → 06-20", "Tu es ici · semaine 2 sur environ 4", "Durée libre"],
	);
	assert.equal(
		stageDatesText(timeline(stages, [], "2026-06-28")[0], day),
		"Environ 3 semaines",
	);
});

test("putting a pathway back says what goes and what stays", () => {
	const message = resetMessage([{ name: "Phase 1" }], true);
	assert.match(message, /d’une phase à l’autre sont effacés/);
	assert.match(message, /rappels faits redeviennent à faire/);
	assert.match(message, /Ton journal, tes séances .* sont gardés/);
	assert.doesNotMatch(resetMessage([{ name: "Phase 1" }], false), /rappels/);
});

test("a parallel pathway under way never hides that the main one has not started", () => {
	const pathway = (id: string, transitions: Transition[], more = {}) => ({
		id,
		archived_at: null as string | null,
		stages: [stage("a", 0, "Étape 1", null)],
		transitions,
		...more,
	});
	const started = [transition("start", "a", "2026-06-01")];
	const main = pathway("main", []);
	assert.equal(pathwayToStart([main, pathway("side", started)]), main);
	// The main one started: a parallel one not started is not pushed forward
	assert.equal(
		pathwayToStart([pathway("main", started), pathway("side", [])]),
		null,
	);
	// The first not archived is the main one; nothing to start without a stage
	assert.equal(
		pathwayToStart([
			pathway("old", [], { archived_at: "2026-05-01T00:00:00Z" }),
			main,
		]),
		main,
	);
	assert.equal(pathwayToStart([pathway("main", [], { stages: [] })]), null);
	assert.equal(pathwayToStart([]), null);
});

test("a day with a cadence and no stage waits for the first start of its plan", () => {
	const today = "2026-06-10";
	const day = (id: string, cadence: "per_day" | "free") => ({
		id,
		name: id,
		position: 0,
		cadence,
		cadence_count: cadence === "free" ? null : 1,
		min_gap_hours: null,
	});
	const program = (id: string, plan: string | null) => ({
		id,
		name: id,
		plan_id: plan,
		program_days: [day(`${id}-daily`, "per_day"), day(`${id}-free`, "free")],
	});
	const programs = [
		program("planned", "plan"),
		program("alone", null),
		program("other", "plan-2"),
	];
	const pathway = (id: string, transitions: Transition[]): PathwayInput => ({
		id,
		name: id,
		archived_at: null,
		plan_id: "plan",
		baseline_from: null,
		baseline_to: null,
		stages: [{ ...stage("a", 0, "Étape 1", null), day_ids: [] }],
		groups: [],
		criteria: [],
		transitions,
	});
	const daily = (pathways: PathwayInput[]) => {
		const links = stageLinks(pathways, today);
		return activeDays(programs, links.stageDays, links.states)
			.filter((item) => item.cadence === "per_day")
			.map((item) => [item.id, item.activeSince]);
	};
	const others = [
		["alone-daily", null],
		["other-daily", null],
	];
	assert.deepEqual(daily([pathway("p", [])]), others);
	assert.deepEqual(
		daily([
			pathway("p", []),
			pathway("q", [transition("start", "a", "2026-06-05")]),
			pathway("r", [transition("start", "a", "2026-06-08")]),
		]),
		[["planned-daily", "2026-06-05"], ...others],
	);
	// Free days are never due: they stay listed
	const links = stageLinks([pathway("p", [])], today);
	assert.ok(
		activeDays(programs, links.stageDays, links.states).some(
			(item) => item.id === "planned-free",
		),
	);
});

test("the dates a start gives: reminders follow it, the reference period does not", () => {
	const pathway = {
		baseline_from: "2026-06-02",
		baseline_to: "2026-06-08",
		reminders: [
			{ label: "Bilan", after_days: 8, done_on: null },
			{ label: "Photo", after_days: 0, done_on: null },
			{ label: "Fait", after_days: 1, done_on: "2026-06-02" },
		],
	};
	const fixed = { from: "2026-06-02", to: "2026-06-08" };
	assert.deepEqual(startDates(pathway, "2026-06-01"), {
		moving: [
			{ label: "Photo", day: "2026-06-01" },
			{ label: "Bilan", day: "2026-06-09" },
		],
		fixed,
	});
	assert.deepEqual(startDates(pathway, "2026-06-10").fixed, fixed);
});

test("a reference period is set to days 2 to 8, with only what shares it in the same plan", () => {
	const pathway = {
		plan_id: "plan",
		baseline_from: "2026-06-02",
		baseline_to: "2026-06-08",
	};
	const indicator = (id: string, more = {}) => ({
		id,
		name: id,
		plan_id: "plan" as string | null,
		archived_at: null,
		ask_from: "2026-06-02" as string | null,
		ask_until: "2026-06-08" as string | null,
		...more,
	});
	const indicators = [
		indicator("same"),
		indicator("other plan", { plan_id: "plan-2" }),
		indicator("no plan", { plan_id: null }),
		indicator("other end", { ask_until: "2026-06-09" }),
		indicator("open end", { ask_until: null }),
		indicator("always", { ask_from: null, ask_until: null }),
		indicator("archived", { archived_at: "2026-06-01T00:00:00Z" }),
	];
	assert.deepEqual(referenceShift(pathway, indicators, "2026-06-28"), {
		from: "2026-06-02",
		to: "2026-06-08",
		// Over the end of the month, and still seven days
		newFrom: "2026-06-29",
		newTo: "2026-07-05",
		indicators: [{ id: "same", name: "same" }],
	});
	// Already on days 2 to 8, or no period: nothing to offer
	assert.equal(referenceShift(pathway, indicators, "2026-06-01"), null);
	assert.equal(
		referenceShift(
			{ plan_id: "plan", baseline_from: null, baseline_to: null },
			indicators,
			"2026-06-28",
		),
		null,
	);
	// A pathway in no plan takes no indicator along
	assert.deepEqual(
		referenceShift({ ...pathway, plan_id: null }, indicators, "2026-06-28")
			?.indicators,
		[],
	);
});
