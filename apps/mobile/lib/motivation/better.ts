// « Est-ce que ça va mieux ? »: the one answer on top of Progrès. It only reads what the user notes and
// the direction they gave each indicator (« plus bas, c'est mieux »): the average of the last days
// against the first values noted. No threshold of the app's own beyond « it moved enough to be seen »,
// no advice. Pure, unit-tested with `npm test`.
import { compareToStart, seriesOf, type Point } from "../journal/aggregates.ts";
import { addDays } from "../journal/dates.ts";
import {
	byPosition,
	pinnedIndicators,
	type Indicator,
} from "../journal/indicators.ts";
import { formatNumber, type Entry } from "../journal/values.ts";
import type { DayKey } from "../pathway/model.ts";

/** Without a pinned indicator, the first ones that can answer, three at most */
const FALLBACK_COUNT = 3;
/** A move under this share of the scale (or of the starting value) reads as stable */
const STEADY_SHARE = 0.05;

export type Move = "good" | "bad" | "steady";

export type FollowedIndicator<T extends Indicator = Indicator> = {
	indicator: T;
	/** Averages of the first values and of the last days; null while there are not enough values */
	start: number | null;
	current: number | null;
	/** How many values each average is made of */
	startCount: number;
	currentCount: number;
	/** null: not enough values, or an indicator without a direction */
	move: Move | null;
};

export type Answer =
	| "better"
	| "worse"
	/** Better on one thing, worse on another */
	| "mixed"
	| "steady"
	/** Something can answer, but there are not enough values yet */
	| "too_early"
	/** Nothing the user notes can answer */
	| "nothing";

/** The days averaged now, the first values averaged, and how many values each side needs at least */
const windowOf = (indicator: Pick<Indicator, "cadence">) =>
	indicator.cadence === "weekly"
		? { days: 28, count: 4, needed: 2 }
		: { days: 7, count: 7, needed: 3 };

const isMeasured = (indicator: Indicator) =>
	indicator.kind !== "choice" && indicator.cadence !== "periodic";

const canAnswer = (indicator: Indicator) =>
	isMeasured(indicator) && indicator.lower_is_better !== null;

function moveOf(indicator: Indicator, start: number, current: number): Move {
	const span =
		indicator.kind === "yes_no"
			? 1
			: indicator.kind === "scale" &&
				  indicator.min_value !== null &&
				  indicator.max_value !== null
				? indicator.max_value - indicator.min_value
				: Math.abs(start);
	const delta = current - start;
	if (Math.abs(delta) < Math.max(0.05, span * STEADY_SHARE)) return "steady";
	return delta < 0 === indicator.lower_is_better ? "good" : "bad";
}

function follow<T extends Indicator>(
	indicator: T,
	points: Point[],
	today: DayKey,
): FollowedIndicator<T> {
	const { days, count, needed } = windowOf(indicator);
	const from = addDays(today, -(days - 1));
	const recent = points.filter((p) => p.date >= from && p.date <= today).length;
	const before = points.filter((p) => p.date < from).length;
	const enough = isMeasured(indicator) && recent >= needed && before >= needed;
	const { start, current } = enough
		? compareToStart(points, today, days, count)
		: { start: null, current: null };
	return {
		indicator,
		start,
		current,
		startCount: Math.min(before, count),
		currentCount: recent,
		move:
			start !== null && current !== null && indicator.lower_is_better !== null
				? moveOf(indicator, start, current)
				: null,
	};
}

/**
 * The indicators that answer, each with where it started and where it is: the pinned ones, else the
 * first ones with a direction that have values
 */
export function followedIndicators<T extends Indicator>(
	indicators: T[],
	entries: Entry[],
	today: DayKey,
): FollowedIndicator<T>[] {
	const pinned = pinnedIndicators(indicators);
	const noted = new Set(entries.map((entry) => entry.indicator_id));
	const chosen =
		pinned.length > 0
			? pinned
			: indicators
					.filter(
						(indicator) =>
							indicator.archived_at === null &&
							canAnswer(indicator) &&
							noted.has(indicator.id),
					)
					.sort(byPosition)
					.slice(0, FALLBACK_COUNT);
	return chosen.map((indicator) =>
		follow(indicator, seriesOf(entries, indicator.id, null), today),
	);
}

export function answerOf(followed: FollowedIndicator[]): Answer {
	const moves = followed.flatMap((item) => (item.move ? [item.move] : []));
	if (moves.length === 0) {
		return followed.some((item) => canAnswer(item.indicator))
			? "too_early"
			: "nothing";
	}
	const good = moves.includes("good");
	const bad = moves.includes("bad");
	if (good && bad) return "mixed";
	if (good) return "better";
	if (bad) return "worse";
	return "steady";
}

const ANSWERS: Record<Answer, { title: string; detail: string }> = {
	better: {
		title: "Oui, ça va mieux qu’au début",
		detail: "D’après ce que tu notes ces derniers jours.",
	},
	worse: {
		title: "Pas pour l’instant",
		detail: "D’après ce que tu notes, c’est moins bien qu’au début.",
	},
	mixed: {
		title: "En partie",
		detail: "Mieux qu’au début sur un point, moins bien sur un autre.",
	},
	steady: {
		title: "C’est stable",
		detail: "Ce que tu notes ressemble à tes débuts.",
	},
	too_early: {
		title: "Trop tôt pour le dire",
		detail:
			"Il faut quelques valeurs de tes débuts et des derniers jours pour comparer.",
	},
	nothing: {
		title: "Est-ce que ça va mieux ?",
		detail:
			"Choisis ce que tu veux suivre, en indiquant si plus haut ou plus bas est mieux.",
	},
};

export const answerText = (answer: Answer) => ANSWERS[answer];

/** An average as it reads: « 3,1 », « 72,5 kg », « 40 % de oui » */
export function averageText(
	indicator: Pick<Indicator, "kind" | "unit">,
	value: number,
): string {
	if (indicator.kind === "yes_no") return `${Math.round(value * 100)} % de oui`;
	const text = formatNumber(Math.round(value * 10) / 10);
	return indicator.unit ? `${text} ${indicator.unit}` : text;
}
