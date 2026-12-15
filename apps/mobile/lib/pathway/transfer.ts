// Pathways and movements as the complete export writes them: the keys of the import file
// (import.ts, docs/IMPORT.md), names instead of ids, so that an export reads back into another
// account. Pure, unit-tested with `npm test`.
import type { SavedPathway } from "./document.ts";
import type { DayRef } from "./import.ts";
import type { Criterion, TransitionKind } from "./model.ts";
import { exportReminders, type PathwayReminder } from "./reminders.ts";

/** A saved pathway with its history (a PathwayDetail fits) */
export type PathwayForExport = SavedPathway & {
	id: string;
	position: number;
	archived_at: string | null;
	/** Its plan (ADR-0011); missing: in no plan */
	plan_id?: string | null;
	transitions: {
		to_stage_id: string | null;
		to_stage_name: string | null;
		kind: TransitionKind;
		effective_on: string;
		created_at: string;
		proposed: boolean;
		reason: string | null;
		note: string | null;
	}[];
	/** Its dated reminders; missing: none */
	reminders?: PathwayReminder[];
};

/** A movement of the user (a movements row fits) */
export type MovementForExport = {
	name: string;
	measure: "reps" | "duration";
	load_type: "external" | "bodyweight_plus" | "assisted" | "none";
	unilateral: boolean;
	increment_kg: number | null;
	notes: string | null;
};

export type ExportNames = {
	/** Indicator id → the name it is exported under */
	indicators: Map<string, string>;
	/** Program day id → its program and day names */
	days: Map<string, DayRef>;
	/** Plan id → its name (ADR-0011); missing: no plan written */
	plan?: (planId: string | null | undefined) => string | null;
	/** Movement id → its name, for performance criteria (missing: none) */
	movements?: Map<string, string>;
};

// Drops the keys that hold nothing: a missing key always means "no value"
function compact<T extends Record<string, unknown>>(row: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(row).filter(
			([, value]) =>
				value !== null &&
				value !== undefined &&
				value !== "" &&
				!(Array.isArray(value) && value.length === 0),
		),
	) as Partial<T>;
}

const byPosition = (a: { position: number }, b: { position: number }) =>
	a.position - b.position;

/** The user's own movements, by name */
export function exportMovements(movements: MovementForExport[]) {
	return [...movements]
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((movement) =>
			compact({
				name: movement.name,
				measure: movement.measure,
				load_type: movement.load_type,
				unilateral: movement.unilateral ? true : null,
				increment_kg: movement.increment_kg,
				notes: movement.notes,
			}),
		);
}

/**
 * A criterion as the import reads it. `rules`: every criterion of its pathway, for the labels of the
 * watch rules an episode reads.
 */
function exportCriterion(c: Criterion, names: ExportNames, rules: Criterion[]) {
	const common = {
		label: c.label,
		action: c.role === "watch" ? c.watch_action : null,
	};
	switch (c.kind) {
		case "indicator":
			return compact({
				kind: c.kind,
				indicator: c.indicator_id ? names.indicators.get(c.indicator_id) : null,
				aggregate: c.aggregate,
				comparator: c.comparator,
				threshold: c.threshold,
				reference: c.reference === "baseline" ? c.reference : null,
				reference_mode:
					c.reference === "baseline" && c.reference_mode === "percent"
						? c.reference_mode
						: null,
				reference_days: c.reference_days ?? null,
				reference_stat: c.reference_days ? (c.reference_stat ?? null) : null,
				reference_offset_days: c.reference_days
					? (c.reference_offset_days ?? null)
					: null,
				reference_cap:
					c.reference_days &&
					c.reference_cap_plus !== null &&
					c.reference_cap_plus !== undefined
						? { baseline_plus: c.reference_cap_plus }
						: null,
				exclude_indicator: c.exclude_indicator_id
					? names.indicators.get(c.exclude_indicator_id)
					: null,
				end_comparator: c.end_comparator ?? null,
				end_threshold: c.end_threshold ?? null,
				end_count: c.end_count ?? null,
				window_days: c.window_days,
				count_min: c.count_min,
				count_max: c.count_max,
				min_entries: c.min_entries,
				...common,
			});
		case "sessions":
			return compact({
				kind: c.kind,
				measure: c.session_measure,
				day: c.program_day_id ? names.days.get(c.program_day_id) : null,
				count_min: c.count_min,
				threshold: c.threshold,
				window_days: c.window_days,
				...common,
			});
		case "min_days":
			return compact({ kind: c.kind, count_min: c.count_min, ...common });
		case "episode":
			return compact({
				kind: c.kind,
				// The import finds them by their label among the pathway's watch rules
				rules: (c.episode_rule_ids ?? []).flatMap((id) => {
					const rule = rules.find((item) => item.id === id);
					return rule?.label ? [rule.label] : [];
				}),
				indicator: c.indicator_id ? names.indicators.get(c.indicator_id) : null,
				aggregate: c.aggregate,
				window_days: c.window_days,
				count_min: c.count_min,
				count_max: c.count_max,
				min_entries: c.min_entries,
				...common,
			});
		case "performance":
			return compact({
				kind: c.kind,
				movement: c.movement_id
					? (names.movements?.get(c.movement_id) ?? c.movement?.name)
					: null,
				measure: c.perf_metric,
				sets: c.perf_sets,
				reps: c.perf_reps,
				weight: c.perf_weight,
				seconds: c.perf_duration_seconds,
				within_tolerance: c.perf_within_tolerance ? true : null,
				window_days: c.window_days,
				...common,
			});
		case "manual":
			return compact({
				kind: c.kind,
				...common,
				confirmed_on: c.role === "advance" ? c.confirmed_on : null,
			});
	}
}

// A stage's advance criteria in their order, each group written where its first criterion stands
function exportStageCriteria(
	stageId: string,
	pathway: PathwayForExport,
	names: ExportNames,
) {
	const criteria = pathway.criteria
		.filter((c) => c.stage_id === stageId && c.role === "advance")
		.sort(byPosition);
	const written = new Set<string>();
	const items: Record<string, unknown>[] = [];
	for (const c of criteria) {
		if (c.group_id === null) {
			items.push(exportCriterion(c, names, pathway.criteria));
			continue;
		}
		if (written.has(c.group_id)) continue;
		written.add(c.group_id);
		const group = pathway.groups.find((g) => g.id === c.group_id);
		items.push(
			compact({
				kind: "group",
				min_met: group?.min_met ?? 1,
				label: group?.label ?? null,
				criteria: criteria
					.filter((member) => member.group_id === c.group_id)
					.map((member) => exportCriterion(member, names, pathway.criteria)),
			}),
		);
	}
	return items;
}

const watchOf = (
	pathway: PathwayForExport,
	stageId: string | null,
	names: ExportNames,
) =>
	pathway.criteria
		.filter((c) => c.stage_id === stageId && c.role === "watch")
		.sort(byPosition)
		.map((c) => exportCriterion(c, names, pathway.criteria));

/** The pathways in their order, with their stages, rules and history, as the import reads them */
export function exportPathways(
	pathways: PathwayForExport[],
	names: ExportNames,
) {
	return [...pathways].sort(byPosition).map((pathway) => {
		const stages = [...pathway.stages].sort(byPosition);
		const stageName = new Map(stages.map((stage) => [stage.id, stage.name]));
		return compact({
			name: pathway.name,
			plan: names.plan?.(pathway.plan_id) ?? null,
			note: pathway.note,
			archived: pathway.archived_at !== null ? true : null,
			baseline:
				pathway.baseline_from && pathway.baseline_to
					? { from: pathway.baseline_from, to: pathway.baseline_to }
					: null,
			stages: stages.map((stage) =>
				compact({
					name: stage.name,
					expected_days: stage.expected_days,
					note: stage.note,
					days: stage.day_ids
						.map((id) => names.days.get(id))
						.filter((ref): ref is DayRef => ref !== undefined)
						.sort(
							(a, b) =>
								a.program.localeCompare(b.program) ||
								a.day.localeCompare(b.day),
						),
					criteria: exportStageCriteria(stage.id, pathway, names),
					watch: watchOf(pathway, stage.id, names),
				}),
			),
			watch: watchOf(pathway, null, names),
			history: [...pathway.transitions]
				.sort(
					(a, b) =>
						a.effective_on.localeCompare(b.effective_on) ||
						a.created_at.localeCompare(b.created_at),
				)
				.map((transition) => {
					const current =
						transition.to_stage_id !== null
							? stageName.get(transition.to_stage_id)
							: undefined;
					return compact({
						kind: transition.kind,
						// The stage's name today, or the one it had when it was deleted
						stage: current ?? transition.to_stage_name,
						// Said in the file: the import leaves such a transition out instead of refusing it
						stage_deleted:
							transition.kind !== "finish" && current === undefined
								? true
								: null,
						effective_on: transition.effective_on,
						proposed: transition.proposed ? true : null,
						reason: transition.reason,
						note: transition.note,
					});
				}),
			reminders: exportReminders(pathway.reminders ?? []),
		});
	});
}
