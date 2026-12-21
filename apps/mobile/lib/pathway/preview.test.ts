import assert from "node:assert/strict";
import { test } from "node:test";

import type { ActiveDay, Criterion } from "./model.ts";
import { pathwayPreview } from "./preview.ts";

const criterion = (more: Partial<Criterion>): Criterion => ({
	id: "c",
	stage_id: "a",
	group_id: null,
	role: "advance",
	kind: "manual",
	position: 0,
	label: null,
	indicator_id: null,
	aggregate: null,
	comparator: null,
	threshold: null,
	reference: "value",
	window_days: null,
	count_min: null,
	count_max: null,
	min_entries: null,
	program_day_id: null,
	session_measure: null,
	watch_action: null,
	confirmed_on: null,
	...more,
});

const day = (id: string, more: Partial<ActiveDay> = {}): ActiveDay => ({
	id,
	name: `Séance ${id}`,
	programId: "x",
	programName: "X",
	cadence: "per_week",
	count: 3,
	minGapHours: null,
	activeSince: null,
	...more,
});

test("the whole pathway reads before it starts: sessions, conditions, watch rules", () => {
	const preview = pathwayPreview(
		{
			id: "p",
			name: "Parcours A",
			archived_at: null,
			baseline_from: null,
			baseline_to: null,
			stages: [
				{
					id: "b",
					position: 1,
					name: "Étape 2",
					expected_days: null,
					day_ids: [],
				},
				{
					id: "a",
					position: 0,
					name: "Étape 1",
					expected_days: 21,
					day_ids: ["1", "2"],
				},
			],
			groups: [
				{ id: "g", stage_id: "a", position: 0, label: null, min_met: 1 },
			],
			criteria: [
				criterion({ id: "c1", kind: "min_days", count_min: 14 }),
				criterion({ id: "c2", label: "Condition 1", group_id: "g" }),
				criterion({ id: "c3", label: "Condition 2", group_id: "g" }),
				criterion({
					id: "w1",
					role: "watch",
					label: "Vigilance 1",
					stage_id: null,
				}),
				criterion({ id: "w2", role: "watch", label: "Vigilance 2" }),
			],
			transitions: [],
		},
		{
			indicators: [],
			days: [day("2", { cadence: "free", count: null }), day("1"), day("3")],
		},
	);
	assert.deepEqual(preview, {
		stages: [
			{
				stageId: "a",
				name: "Étape 1",
				expectedDays: 21,
				sessions: [
					{ id: "2", name: "Séance 2", rhythm: "Libre" },
					{ id: "1", name: "Séance 1", rhythm: "3 fois par semaine" },
				],
				conditions: [
					{ title: "Au moins 14 jours dans l’étape", rules: [] },
					{ title: "Au moins 1 sur 2", rules: ["Condition 1", "Condition 2"] },
				],
				watch: ["Vigilance 2"],
			},
			{
				stageId: "b",
				name: "Étape 2",
				expectedDays: null,
				sessions: [],
				conditions: [],
				watch: [],
			},
		],
		watch: ["Vigilance 1"],
	});
});
