import assert from "node:assert/strict";
import { test } from "node:test";

import { activeDays, type Stage, type Transition } from "./model.ts";
import { stageLinks, type PathwayInput } from "./overview.ts";
import { dueReminders } from "./reminders.ts";
import {
	lengthText,
	movableStart,
	pathwaySizeText,
	stageWord,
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
