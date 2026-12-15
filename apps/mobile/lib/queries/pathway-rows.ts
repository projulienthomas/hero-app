// Reading every pathway of the user with what the screens, the export and the import need, from a
// client passed in (the app's, or a script's against a local database).
import type { PathwayDetail } from "./types";
import { unwrap, type Client } from "./results.ts";

const PATHWAY_SELECT =
	"*, pathway_stages(*, pathway_stage_days(program_day_id), pathway_criterion_groups(*)), pathway_criteria(*, movement:movements(name)), pathway_transitions(*), pathway_reminders(*)";

const byPosition = (a: { position: number }, b: { position: number }) =>
	a.position - b.position;

// Every pathway of the user, the main one first, with stages, groups, criteria, transitions and
// reminders (ADR-0004). Archived ones are included: the screens leave them out.
export async function fetchPathways(client: Client): Promise<PathwayDetail[]> {
	const rows = unwrap(
		await client
			.from("pathways")
			.select(PATHWAY_SELECT)
			.order("position", { ascending: true })
			.order("created_at", { ascending: true }),
	);
	return rows.map((row) => {
		const {
			pathway_stages: stageRows,
			pathway_criteria: criteria,
			pathway_transitions: transitions,
			pathway_reminders: reminders,
			...pathway
		} = row;
		const stages = [...stageRows].sort(byPosition);
		return {
			...pathway,
			stages: stages.map(
				({
					pathway_stage_days: days,
					pathway_criterion_groups: _groups,
					...stage
				}) => ({
					...stage,
					day_ids: days.map((day) => day.program_day_id),
				}),
			),
			groups: stages
				.flatMap((stage) => stage.pathway_criterion_groups)
				.sort(byPosition),
			criteria: [...criteria].sort(byPosition),
			reminders: [...reminders].sort(
				(a, b) =>
					a.after_days - b.after_days ||
					a.created_at.localeCompare(b.created_at),
			),
			transitions: [...transitions].sort(
				(a, b) =>
					a.effective_on.localeCompare(b.effective_on) ||
					a.created_at.localeCompare(b.created_at),
			),
		};
	});
}
