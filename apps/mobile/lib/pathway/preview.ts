// The whole of a pathway before it starts: for each stage how long it lasts, the sessions of a typical
// week and what it takes to move on, then the watch rules. Nothing is evaluated: there is nothing to
// evaluate yet. Pure, unit-tested with `npm test`.
import { cadenceText } from "./cadence.ts";
import { ruleOnly, type EvalContext } from "./criteria.ts";
import type { ActiveDay, Criterion } from "./model.ts";
import { criterionMovements, type PathwayInput } from "./overview.ts";

export type StagePreview = {
	stageId: string;
	name: string;
	expectedDays: number | null;
	/** The sessions of the stage, each with how often: "3 fois par semaine, 48 h entre deux" */
	sessions: { id: string; name: string; rhythm: string }[];
	/** What it takes to move on: each rule, and each "at least k of n" with its rules */
	conditions: { title: string; rules: string[] }[];
	/** The watch rules of this stage only */
	watch: string[];
};

export type PathwayPreview = {
	stages: StagePreview[];
	/** The watch rules of every stage */
	watch: string[];
};

/** A watch rule: the user's own words first, else the rule */
const watchText = (c: Criterion, rule: string) => c.label?.trim() || rule;

export function pathwayPreview(
	pathway: PathwayInput,
	names: {
		indicators: EvalContext["indicators"];
		/** Every program day (criteriaDays) */
		days: ActiveDay[];
	},
): PathwayPreview {
	const context = {
		indicators: names.indicators,
		days: names.days,
		movements: criterionMovements(pathway.criteria),
		rules: pathway.criteria,
	};
	const textOf = (c: Criterion) => ruleOnly(c, context).rule;
	const watchOf = (stageId: string | null) =>
		pathway.criteria
			.filter((c) => c.role === "watch" && c.stage_id === stageId)
			.map((c) => watchText(c, textOf(c)));

	return {
		stages: [...pathway.stages]
			.sort((a, b) => a.position - b.position)
			.map((stage) => {
				const own = pathway.criteria.filter(
					(c) => c.role === "advance" && c.stage_id === stage.id,
				);
				const groups = pathway.groups.filter(
					(group) => group.stage_id === stage.id,
				);
				const isGrouped = (c: Criterion) =>
					groups.some((group) => group.id === c.group_id);
				return {
					stageId: stage.id,
					name: stage.name,
					expectedDays: stage.expected_days,
					// In the programs' order, as everywhere else
					sessions: names.days
						.filter((day) => stage.day_ids.includes(day.id))
						.map((day) => ({
							id: day.id,
							name: day.name,
							rhythm: cadenceText(day.cadence, day.count, day.minGapHours),
						})),
					conditions: [
						...own
							.filter((c) => !isGrouped(c))
							.map((c) => ({ title: textOf(c), rules: [] })),
						...groups.map((group) => {
							const rules = own
								.filter((c) => c.group_id === group.id)
								.map(textOf);
							const least = `Au moins ${group.min_met} sur ${rules.length}`;
							return {
								title: group.label
									? `${group.label} (${least.toLowerCase()})`
									: least,
								rules,
							};
						}),
					],
					watch: watchOf(stage.id),
				};
			}),
		watch: watchOf(null),
	};
}
