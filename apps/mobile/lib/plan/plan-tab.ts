// What the « Programme » tab and a stage's screen write: where the user stands (« Phase 1 sur 4 ·
// semaine 2 »), how long a stage lasts, what is done in it in one line, what is left before the next
// one, and the sessions done whatever the stage. The words describe the user's own program, never
// advice, and an indicative length is never a deadline (docs/PRODUCT.md, principle 7). Pure,
// unit-tested with `npm test`.
import { cadenceText } from "../pathway/cadence.ts";
import { plural, shortDay } from "../pathway/explain.ts";
import type { ActiveDay, StageDay } from "../pathway/model.ts";
import type { PathwayState, TimelineSegment } from "../pathway/position.ts";
import type { Proposal } from "../pathway/proposal.ts";
import { stageWord } from "../pathway/start.ts";

type NamedStage = { id: string; name: string };

/**
 * The user's word for a stage, as the screens need it. Both words are feminine: `of` is the word after
 * « de » (« Changer de phase », « Changer d’étape »).
 */
export function stageWords(stages: Pick<NamedStage, "name">[]): {
	one: "phase" | "étape";
	title: string;
	of: string;
} {
	return stageWord(stages) === "phase"
		? { one: "phase", title: "Phase", of: "de phase" }
		: { one: "étape", title: "Étape", of: "d’étape" };
}

/** The week a day falls in, from 1: days 1 to 7 are week 1 */
export const weekOf = (day: number) => Math.max(1, Math.ceil(day / 7));

/** « Phase 2 sur 4 », from the stages in their order; null for a stage that is not one of them */
export function stagePlaceText(
	stages: NamedStage[],
	stageId: string | null,
): string | null {
	const index = stages.findIndex((stage) => stage.id === stageId);
	return index < 0
		? null
		: `${stageWords(stages).title} ${index + 1} sur ${stages.length}`;
}

/** Where a pathway stands: « Phase 1 sur 4 · semaine 2 », « Pas encore commencé », « Terminé » */
export function placeText(
	stages: NamedStage[],
	state: Pick<PathwayState, "status" | "stageId" | "daysInStage">,
): string {
	if (state.status === "not_started") return "Pas encore commencé";
	if (state.status === "finished") return "Terminé";
	return [
		stagePlaceText(stages, state.stageId) ??
			`${stageWords(stages).title} supprimée`,
		state.daysInStage === null ? null : `semaine ${weekOf(state.daysInStage)}`,
	]
		.filter(Boolean)
		.join(" · ");
}

/** A length in the words of a calendar: « 10 jours », « 3 semaines » from two weeks on */
export function lengthText(days: number): string {
	return days < 14
		? plural(days, "jour")
		: plural(Math.round(days / 7), "semaine");
}

/** The time of a stage in one line, by where it stands */
export function stageTimeText(
	segment: Pick<
		TimelineSegment,
		"state" | "days" | "from" | "to" | "visits"
	> & {
		expectedDays: number | null;
	},
	daysInStage: number | null,
): string {
	const about =
		segment.expectedDays === null
			? null
			: `environ ${lengthText(segment.expectedDays)}`;
	switch (segment.state) {
		case "current":
			return [
				daysInStage === null ? "En cours" : `Semaine ${weekOf(daysInStage)}`,
				about && `${about} en tout`,
			]
				.filter(Boolean)
				.join(" · ");
		case "past": {
			const length = `Faite en ${lengthText(segment.days ?? 0)}`;
			return segment.visits === 1 && segment.from && segment.to
				? `${length} · ${shortDay(segment.from)} → ${shortDay(segment.to)}`
				: length;
		}
		case "skipped":
			return "Passée sans la faire";
		case "upcoming":
			return about ? about.replace(/^e/, "E") : "Durée libre";
	}
}

/** The whole program's indicative length: « Environ 19 semaines en tout »; null when a stage has none */
export function totalLengthText(
	stages: { expected_days: number | null }[],
): string | null {
	if (stages.length === 0) return null;
	let total = 0;
	for (const stage of stages) {
		if (stage.expected_days === null) return null;
		total += stage.expected_days;
	}
	return `Environ ${lengthText(total)} en tout`;
}

/**
 * A session's name inside its stage, without the stage repeated at its end: « Routine · phase 1 » is
 * « Routine » in « Phase 1 : reprise », and stays whole in any other stage
 */
export function dayNameInStage(name: string, stageName: string): string {
	const match = /^(.*\S)\s*(?:[·–—-]\s+|\()([^·()]+)\)?$/u.exec(name.trim());
	if (!match) return name;
	const suffix = match[2].trim().toLowerCase();
	const stage = stageName.trim().toLowerCase();
	const repeats =
		stage.startsWith(suffix) &&
		!/^[\p{L}\p{N}]/u.test(stage.slice(suffix.length));
	return repeats ? match[1] : name;
}

/** What is done, in one line: « Routine, Salle, Cardio et 2 autres »; null without a session */
export function namesText(names: string[], shown = 3): string | null {
	const unique = [...new Set(names)];
	if (unique.length === 0) return null;
	// One name more is as short as « et 1 autre »
	if (unique.length <= shown + 1) return unique.join(", ");
	return `${unique.slice(0, shown).join(", ")} et ${unique.length - shown} autres`;
}

/** How often a session comes: « 3 fois par semaine », « Quand tu veux » without a cadence */
export function dayCadenceText(
	day: Pick<ActiveDay, "cadence" | "count" | "minGapHours">,
): string {
	const text = cadenceText(day.cadence, day.count, day.minGapHours);
	return text.replace(/^Libre/, "Quand tu veux");
}

/**
 * What is left before the next stage, in one sentence. The words count the user's own conditions; the
 * change of stage itself is always theirs.
 */
export function toNextText(input: {
	met: number;
	total: number;
	proposal: Proposal | null;
}): string {
	if (input.total === 0) return "Tu passes à la suite quand tu le décides.";
	if (input.proposal?.kind === "advance") {
		return "Toutes les conditions sont remplies.";
	}
	if (input.proposal?.kind === "confirm_needed") {
		const count = input.proposal.pending.length;
		return `Il reste ${plural(count, "point")} à confirmer toi-même.`;
	}
	return `${plural(input.met, "condition")} sur ${input.total} ${input.met > 1 ? "remplies" : "remplie"}.`;
}

/**
 * How many conditions lead out of a stage: each of its own, and one for a group (« au moins 2 sur 3 »),
 * as the evaluation counts them
 */
export function conditionCount(
	criteria: {
		stage_id: string | null;
		group_id: string | null;
		role: "advance" | "watch";
	}[],
	groups: { id: string; stage_id: string }[],
	stageId: string,
): number {
	const own = groups.filter((group) => group.stage_id === stageId);
	const alone = criteria.filter(
		(criterion) =>
			criterion.stage_id === stageId &&
			criterion.role === "advance" &&
			!own.some((group) => group.id === criterion.group_id),
	);
	return alone.length + own.length;
}

/** The conditions of a stage that is not current: « 7 conditions, comptées quand tu y seras » */
export function conditionsText(count: number): string {
	return count === 0
		? "Quand tu le décides"
		: `${plural(count, "condition")}, ${count > 1 ? "comptées" : "comptée"} quand tu y seras`;
}

export type OutsideDay<D extends ActiveDay = ActiveDay> = {
	day: D;
	/** The day's name, after its program's when several programs have one of that name */
	label: string;
};

/**
 * The sessions done whatever the stage: linked to none. Those with a cadence first, each group in the
 * programs' and the days' order. A day without any exercise is left out (sign-up creates one).
 */
export function outsideDays<D extends ActiveDay>(input: {
	/** Every day of the plan's programs not archived (activeDays without the stages) */
	days: D[];
	stageDays: StageDay[];
	exerciseCounts: Map<string, number>;
}): OutsideDay<D>[] {
	const linked = new Set(input.stageDays.map((link) => link.program_day_id));
	const days = input.days.filter(
		(day) => !linked.has(day.id) && (input.exerciseCounts.get(day.id) ?? 0) > 0,
	);
	const isShared = (day: D) =>
		days.some((other) => other.id !== day.id && other.name === day.name);
	return [
		...days.filter((day) => day.cadence !== "free"),
		...days.filter((day) => day.cadence === "free"),
	].map((day) => ({
		day,
		label: isShared(day) ? `${day.programName} · ${day.name}` : day.name,
	}));
}

/** The plan's long-term goal shown under its name: the first not reached yet, else the first */
export function headlineGoal<
	G extends {
		horizon: string;
		achieved_at: string | null;
		position: number;
		created_at: string;
	},
>(goals: G[]): G | null {
	const long = goals
		.filter((goal) => goal.horizon === "long")
		.sort(
			(a, b) =>
				a.position - b.position || a.created_at.localeCompare(b.created_at),
		);
	return long.find((goal) => goal.achieved_at === null) ?? long[0] ?? null;
}
