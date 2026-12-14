// Milestones: the stages the user passed (a confirmed advance, a jump forward, the end of a pathway)
// and the goals they marked as achieved, newest first: the « Jalons franchis » timeline of the
// Progression screen and of the home screen's widget. A start, a step back or a jump back is not a
// milestone; an undone transition is gone from the history, so from here too. The celebration at the
// moment of a passage is the same sentence. Pure, unit-tested with `npm test`.
import { addDays, dayKeyOf } from "../journal/dates.ts";
import type { DayKey, TransitionKind } from "../pathway/model.ts";

export type MilestoneKind = "stage" | "finish" | "goal";

export type Milestone = {
	/** The transition's or the goal's id */
	id: string;
	kind: MilestoneKind;
	day: DayKey;
	/** The stage entered, the pathway finished or the goal achieved: "Étape 2", "Parcours A", "Objectif A" */
	title: string;
	/** The stage's pathway, "Parcours terminé" or "Objectif atteint" */
	subtitle: string;
	/** What to open: the pathway, or the goal */
	pathwayId: string | null;
	goalId: string | null;
};

/** The columns of a pathway milestones read (a PathwayDetail fits) */
export type MilestonePathway = {
	id: string;
	name: string;
	stages: { id: string; position: number; name: string }[];
	transitions: {
		id: string;
		from_stage_id: string | null;
		to_stage_id: string | null;
		to_stage_name: string | null;
		kind: TransitionKind;
		effective_on: DayKey;
		created_at: string;
	}[];
};

/** The columns of a goal milestones read (a goals row fits) */
export type MilestoneGoal = {
	id: string;
	title: string;
	achieved_at: string | null;
};

/** Whether a change of stage moves forward: an advance, a finish, or a jump to a later stage */
export function isForward(
	kind: TransitionKind,
	fromPosition: number | null,
	toPosition: number | null,
): boolean {
	if (kind === "advance" || kind === "finish") return true;
	if (kind !== "jump") return false;
	return (
		fromPosition !== null && toPosition !== null && toPosition > fromPosition
	);
}

/** A passage in words, for the timeline and the celebration; null when it is not a milestone */
export function passageMilestone(
	pathway: Pick<MilestonePathway, "id" | "name" | "stages">,
	transition: MilestonePathway["transitions"][number],
): Milestone | null {
	const position = (id: string | null) =>
		pathway.stages.find((stage) => stage.id === id)?.position ?? null;
	if (
		!isForward(
			transition.kind,
			position(transition.from_stage_id),
			position(transition.to_stage_id),
		)
	) {
		return null;
	}
	if (transition.kind === "finish") {
		return {
			id: transition.id,
			kind: "finish",
			day: transition.effective_on,
			title: pathway.name,
			subtitle: "Parcours terminé",
			pathwayId: pathway.id,
			goalId: null,
		};
	}
	const name =
		pathway.stages.find((stage) => stage.id === transition.to_stage_id)?.name ??
		transition.to_stage_name ??
		"Étape";
	return {
		id: transition.id,
		kind: "stage",
		day: transition.effective_on,
		title: name,
		subtitle: pathway.name,
		pathwayId: pathway.id,
		goalId: null,
	};
}

/** Every milestone, newest first (a day's last recorded first) */
export function milestones(
	pathways: MilestonePathway[],
	goals: MilestoneGoal[],
): Milestone[] {
	const items: { milestone: Milestone; at: string }[] = [];
	for (const pathway of pathways) {
		for (const transition of pathway.transitions) {
			const milestone = passageMilestone(pathway, transition);
			if (milestone) items.push({ milestone, at: transition.created_at });
		}
	}
	for (const goal of goals) {
		if (!goal.achieved_at) continue;
		items.push({
			milestone: {
				id: goal.id,
				kind: "goal",
				day: dayKeyOf(new Date(goal.achieved_at)),
				title: goal.title,
				subtitle: "Objectif atteint",
				pathwayId: null,
				goalId: goal.id,
			},
			at: goal.achieved_at,
		});
	}
	return items
		.sort(
			(a, b) =>
				b.milestone.day.localeCompare(a.milestone.day) ||
				new Date(b.at).getTime() - new Date(a.at).getTime(),
		)
		.map((item) => item.milestone);
}

/** The milestones of the last `days` days, today included: what makes the home screen's widget show */
export function recentMilestones(
	items: Milestone[],
	today: DayKey,
	days: number,
): Milestone[] {
	const from = addDays(today, -(days - 1));
	return items.filter((item) => item.day >= from && item.day <= today);
}

/** The sober alert at the moment of a passage or of a goal achieved */
export function milestoneCelebration(milestone: Milestone): {
	title: string;
	message: string;
} {
	switch (milestone.kind) {
		case "finish":
			return {
				title: "Parcours terminé",
				message: `Tu as terminé « ${milestone.title} ». Ce jalon est dans ta progression.`,
			};
		case "stage":
			return {
				title: "Jalon franchi",
				message: `« ${milestone.title} » commence (${milestone.subtitle}). Ce jalon est dans ta progression.`,
			};
		case "goal":
			return {
				title: "Objectif atteint",
				message: `« ${milestone.title} ». Ce jalon est dans ta progression.`,
			};
	}
}

/** The alert at the moment a goal is marked as achieved */
export const goalCelebration = (title: string) =>
	milestoneCelebration({
		id: "",
		kind: "goal",
		day: "",
		title,
		subtitle: "Objectif atteint",
		pathwayId: null,
		goalId: null,
	});
