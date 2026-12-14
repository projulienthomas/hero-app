// Progression engine: from a slot's prescription and the last performance on its movement, computes the
// target of each set, the warm-up ramp and stagnation. Pure functions, no React or Supabase import, so the
// rules run anywhere and are unit-tested (`npm test`). Terms follow GLOSSARY.md.

export type LoadRule = "none" | "same" | "percent" | "step";
export type ProgressionRule =
	| "per_set"
	| "all_sets"
	| "manual"
	| "duration"
	| "volume_then_load";

export type SetPrescription = {
	position: number;
	repMin: number | null;
	repMax: number | null;
	/** Load relative to the previous set's target */
	loadRule: LoadRule;
	/** percent: -10 means 10 % lighter; step: kg added (negative = lighter) */
	loadValue: number | null;
};

export type PerformedSet = {
	weight: number;
	reps: number;
	/** The top of the range the app proposed for this set (logged_sets.target_rep_max), if any */
	targetReps?: number | null;
};

export type TargetReason =
	/** the set reached the top of its rep range last time: load goes up */
	| "increase"
	/** same load as last time (or no load at all), aim for more reps */
	| "repeat"
	/** no history for this set: computed from the previous set's target */
	| "derived"
	/** no history on the movement: the lifter finds the load, starting light */
	| "calibration"
	/** three sessions at the same load without progress: about 10 % lighter to start again */
	| "deload"
	/** three sessions without progress where a lighter load makes no sense (no load, timed, assisted,
	 * already at one increment): the target stays, the screen says why */
	| "stalled";

/** The reasons `logged_sets.target_reason` accepts (a check constraint and save_exercise) */
export type StoredTargetReason =
	| "increase"
	| "repeat"
	| "derived"
	| "calibration";

/**
 * The reason kept with a logged set. The database only knows four reasons: a deload is stored as
 * "derived" (a load computed by the app, not the last one) and a stall as "repeat" (the same target).
 */
export function storedReason(reason: TargetReason): StoredTargetReason {
	if (reason === "deload") return "derived";
	if (reason === "stalled") return "repeat";
	return reason;
}

export type SetTarget = {
	position: number;
	weight: number | null;
	repMin: number | null;
	repMax: number | null;
	reason: TargetReason;
};

export const DEFAULT_INCREMENT = 2.5;
/** Seconds added by the duration rule when the slot has no step of its own */
export const DEFAULT_DURATION_STEP = 5;

/** Rounds to the closest load the gym allows (a multiple of the increment), never below zero */
export function roundToIncrement(
	weight: number,
	increment = DEFAULT_INCREMENT,
): number {
	if (increment <= 0) return Math.max(0, weight);
	return Math.max(0, Math.round(weight / increment) * increment);
}

/** First rep count of the upper half of a range: 8-12 → 10, 10-15 → 13 */
export function upperHalfThreshold(repMin: number, repMax: number): number {
	return Math.ceil((repMin + repMax) / 2);
}

function derive(
	previous: number | null,
	prescription: SetPrescription,
	increment: number,
): number | null {
	if (previous === null) return null;
	switch (prescription.loadRule) {
		case "none":
			return null;
		case "same":
			return previous;
		case "percent":
			return roundToIncrement(
				previous * (1 + (prescription.loadValue ?? 0) / 100),
				increment,
			);
		case "step":
			return roundToIncrement(
				previous + (prescription.loadValue ?? 0),
				increment,
			);
	}
}

/**
 * The sets of a performance that were done: a set logged without reps (or seconds), such as an empty
 * row saved by an older build, is not a performance and never becomes a target.
 */
export function performedSets(sets: PerformedSet[]): PerformedSet[] {
	return sets.filter((set) => set.reps > 0);
}

/**
 * Targets for the next session of a slot.
 *
 * - per_set: each set progresses on its own: +increment once it reached the top of its range.
 * - all_sets: every set gets +increment once all sets are in the upper half of their range.
 * - manual: last loads are repeated.
 * - duration: each set aims at one duration (its last target, else the top of its range); once every
 *   set held its target, every target goes up by `step` seconds. The load stays.
 * - volume_then_load: each set aims at one more rep than last time, up to the top of its range; once
 *   every set reached the top, the load goes up by the increment and the reps start again from the
 *   bottom of the range. Without a load the reps stay at the top.
 * Sets without history are derived from the previous set's target through their load rule.
 * A movement done without a load has no load target: its sets only carry their rep range, and the
 * progression stays on the repetitions (or seconds), whatever the rule.
 * A slot that stagnates (see `stagnates`, never under the manual rule, never when its first set would go
 * up) is deloaded: each set that would repeat its load gets about 10 % less (`deloadWeight`), reason
 * "deload". Without a load, timed, assisted, or already too light to lose an increment, the targets stay
 * and carry the reason "stalled" so the screen can say why.
 */
export function computeTargets(input: {
	prescriptions: SetPrescription[];
	progressionRule: ProgressionRule;
	/** Working sets of the last performance on the movement, in order */
	lastSets: PerformedSet[];
	/**
	 * The performances before the last one, newest first (by session date), each its working sets in
	 * order: what stagnation is read from. Without them there is no stagnation.
	 */
	earlierSets?: PerformedSet[][];
	increment?: number;
	/** The movement is done without any load (load type "none") */
	noLoad?: boolean;
	/** Timed movement: the reps are seconds; a stall never lowers a load */
	timed?: boolean;
	/** Assisted movement: the load is help, a lighter load is harder; a stall never lowers it */
	assisted?: boolean;
	/** The duration rule: seconds added once every set held its target */
	step?: number | null;
}): SetTarget[] {
	const targets = progressionTargets(input);
	const lastSets = performedSets(input.lastSets);
	const first = [...input.prescriptions].sort(
		(a, b) => a.position - b.position,
	)[0];
	// Stagnation only replaces a target that would stay the same: an increase always wins
	if (
		!first ||
		input.progressionRule === "manual" ||
		targets[0]?.reason !== "repeat" ||
		!stagnates([lastSets, ...(input.earlierSets ?? [])])
	)
		return targets;
	return applyStagnation(targets, lastSets, input);
}

/** Sessions without progress, at one load, before a slot is said to stagnate */
export const STAGNATION_SESSIONS = 3;
/** Share of the load kept by a deload */
export const DELOAD_FACTOR = 0.9;

/**
 * Stagnation of a slot, from its movement's performances newest first: the last three were done at the
 * same load on the first working set, and none beat the one before it (more load or more reps on a set,
 * see `improves`). Missing the bottom of the rep range is not stagnation on its own: a lifter adding a
 * rep each session below it (5, 6, 7 toward 8-12), or whose range was just raised, is progressing. A
 * deload lowers the load, so the sessions after it are at another load and never count as stagnation
 * at once.
 */
export function stagnates(performances: PerformedSet[][]): boolean {
	const recent = performances
		.slice(0, STAGNATION_SESSIONS)
		.map((sets) => performedSets(sets));
	if (recent.length < STAGNATION_SESSIONS || recent.some((s) => s.length === 0))
		return false;
	const firsts = recent.map((sets) => sets[0]);
	if (!firsts.every((set) => sameLoad(set.weight, firsts[0].weight)))
		return false;
	return recent.slice(0, -1).every((sets, i) => !improves(sets, recent[i + 1]));
}

function sameLoad(a: number, b: number) {
	return Math.abs(a - b) < 1e-6;
}

/** Rounds a load down to a multiple of the increment (to the hundredth, as loads are stored) */
export function floorToIncrement(
	weight: number,
	increment = DEFAULT_INCREMENT,
): number {
	if (increment <= 0) return Math.max(0, weight);
	const steps = Math.floor(weight / increment + 1e-9);
	return Math.max(0, Math.round(steps * increment * 100) / 100);
}

/**
 * The load of a deload: about 10 % lighter, rounded down to the increment, at least one increment off.
 * Null when that would go below one increment: there is nothing sensible to remove.
 */
export function deloadWeight(
	weight: number,
	increment = DEFAULT_INCREMENT,
): number | null {
	const step = increment > 0 ? increment : DEFAULT_INCREMENT;
	const lowered = Math.min(
		floorToIncrement(weight * DELOAD_FACTOR, step),
		floorToIncrement(weight - step, step),
	);
	return lowered >= step ? lowered : null;
}

// A stagnating slot: each set with history is deloaded and the sets after it derived from it; where a
// lighter load makes no sense the targets stay and say why
function applyStagnation(
	targets: SetTarget[],
	lastSets: PerformedSet[],
	input: Parameters<typeof computeTargets>[0],
): SetTarget[] {
	const increment = input.increment ?? DEFAULT_INCREMENT;
	const first = lastSets[0];
	const canDeload =
		!input.noLoad &&
		!input.timed &&
		!input.assisted &&
		first !== undefined &&
		deloadWeight(first.weight, increment) !== null;
	if (!canDeload) {
		return targets.map((target, i) =>
			lastSets[i] && target.reason === "repeat"
				? { ...target, reason: "stalled" }
				: target,
		);
	}
	const prescriptions = [...input.prescriptions].sort(
		(a, b) => a.position - b.position,
	);
	let previous: number | null = null;
	return targets.map((target, i) => {
		const last = lastSets[i];
		// A back-off set that just reached the top of its range keeps its increase
		if (last && target.reason !== "repeat") {
			previous = target.weight;
			return target;
		}
		const lighter = last ? deloadWeight(last.weight, increment) : null;
		const weight = last
			? (lighter ?? last.weight)
			: derive(previous, prescriptions[i], increment);
		previous = weight;
		return {
			...target,
			weight,
			reason: last ? (lighter !== null ? "deload" : "repeat") : "derived",
		};
	});
}

function progressionTargets(
	input: Parameters<typeof computeTargets>[0],
): SetTarget[] {
	const increment = input.increment ?? DEFAULT_INCREMENT;
	const lastSets = performedSets(input.lastSets);
	const prescriptions = [...input.prescriptions].sort(
		(a, b) => a.position - b.position,
	);

	if (lastSets.length > 0 && input.progressionRule === "duration") {
		return durationTargets(prescriptions, lastSets, input);
	}
	if (lastSets.length > 0 && input.progressionRule === "volume_then_load") {
		return volumeThenLoadTargets(prescriptions, lastSets, input);
	}

	if (input.noLoad) {
		return prescriptions.map((p) => ({
			position: p.position,
			weight: null,
			repMin: p.repMin,
			repMax: p.repMax,
			// Calibration only before the first performance; a set added since has nothing to derive
			reason: lastSets.length === 0 ? "calibration" : "repeat",
		}));
	}

	if (lastSets.length === 0) {
		return prescriptions.map((p) => ({
			position: p.position,
			weight: null,
			repMin: p.repMin,
			repMax: p.repMax,
			reason: "calibration",
		}));
	}

	const allSetsUp =
		input.progressionRule === "all_sets" &&
		prescriptions.every((p, i) => {
			const last = lastSets[i];
			if (!last) return false;
			if (p.repMin === null || p.repMax === null) return false;
			return last.reps >= upperHalfThreshold(p.repMin, p.repMax);
		});

	const targets: SetTarget[] = [];
	let previous: number | null = null;
	for (const [i, p] of prescriptions.entries()) {
		const last = lastSets[i];
		let weight: number | null;
		let reason: TargetReason;
		if (!last) {
			weight = derive(previous, p, increment);
			reason = "derived";
		} else if (input.progressionRule === "per_set") {
			const reachedTop = p.repMax !== null && last.reps >= p.repMax;
			weight = reachedTop ? last.weight + increment : last.weight;
			reason = reachedTop ? "increase" : "repeat";
		} else if (input.progressionRule === "all_sets") {
			weight = allSetsUp ? last.weight + increment : last.weight;
			reason = allSetsUp ? "increase" : "repeat";
		} else {
			weight = last.weight;
			reason = "repeat";
		}
		targets.push({
			position: p.position,
			weight,
			repMin: p.repMin,
			repMax: p.repMax,
			reason,
		});
		previous = weight;
	}
	return targets;
}

// The duration rule: one target per set, all up by the step once every set held its own
function durationTargets(
	prescriptions: SetPrescription[],
	lastSets: PerformedSet[],
	input: Parameters<typeof computeTargets>[0],
): SetTarget[] {
	const increment = input.increment ?? DEFAULT_INCREMENT;
	const step =
		input.step && input.step > 0 ? input.step : DEFAULT_DURATION_STEP;
	const goal = (p: SetPrescription, last: PerformedSet | undefined) =>
		last?.targetReps ?? p.repMax ?? p.repMin;
	const allHeld = prescriptions.every((p, i) => {
		const last = lastSets[i];
		const target = goal(p, last);
		return last !== undefined && target !== null && last.reps >= target;
	});
	let previous: number | null = null;
	return prescriptions.map((p, i) => {
		const last = lastSets[i];
		const target = goal(p, last);
		const seconds =
			target === null
				? null
				: allHeld && last
					? // Logged without a target (by hand): the seconds this set held
						(last.targetReps ?? last.reps) + step
					: target;
		const weight = input.noLoad
			? null
			: last
				? last.weight
				: derive(previous, p, increment);
		previous = weight;
		return {
			position: p.position,
			weight,
			repMin: seconds ?? p.repMin,
			repMax: seconds ?? p.repMax,
			reason: !last ? "derived" : allHeld ? "increase" : "repeat",
		};
	});
}

// The volume then load rule: one more rep per set up to the top of the range, then more load and back
// to the bottom
function volumeThenLoadTargets(
	prescriptions: SetPrescription[],
	lastSets: PerformedSet[],
	input: Parameters<typeof computeTargets>[0],
): SetTarget[] {
	const increment = input.increment ?? DEFAULT_INCREMENT;
	const allTop = prescriptions.every((p, i) => {
		const last = lastSets[i];
		return last !== undefined && p.repMax !== null && last.reps >= p.repMax;
	});
	const loadUp = allTop && !input.noLoad;
	let previous: number | null = null;
	return prescriptions.map((p, i) => {
		const last = lastSets[i];
		if (!last) {
			const weight = input.noLoad ? null : derive(previous, p, increment);
			previous = weight;
			return {
				position: p.position,
				weight,
				repMin: p.repMin,
				repMax: p.repMax,
				reason: "derived",
			};
		}
		const weight = input.noLoad
			? null
			: loadUp
				? last.weight + increment
				: last.weight;
		previous = weight;
		let reps: number | null;
		if (loadUp) reps = p.repMin ?? p.repMax;
		else if (p.repMax === null) reps = p.repMin;
		else reps = Math.min(p.repMax, Math.max(p.repMin ?? 0, last.reps + 1));
		return {
			position: p.position,
			weight,
			repMin: reps ?? p.repMin,
			repMax: reps ?? p.repMax,
			reason: loadUp ? "increase" : "repeat",
		};
	});
}

/** True when a performance beats another: more load on a set, or more reps at the same load */
export function improves(
	next: PerformedSet[],
	previous: PerformedSet[],
): boolean {
	return next.some((set, i) => {
		const before = previous[i];
		if (!before) return true;
		return (
			set.weight > before.weight ||
			(set.weight === before.weight && set.reps > before.reps)
		);
	});
}

/**
 * Load to restart with when coming back to a movement after an alternative: about 5 % lighter
 * (docs/FLOWS.md, "Swap a movement"). Not used yet: the app does not know yet that a slot comes back
 * from an alternative.
 */
export function reentryWeight(
	lastWeight: number,
	increment = DEFAULT_INCREMENT,
): number {
	return roundToIncrement(lastWeight * 0.95, increment);
}

/**
 * Warm-up ramp toward a working load: from the empty bar, adding `stepPerSide` kg on each side, fewer
 * reps as the load rises, last set close to the working load.
 */
export function warmupRamp(input: {
	workingWeight: number;
	barWeight?: number;
	stepPerSide?: number;
}): PerformedSet[] {
	const bar = input.barWeight ?? 20;
	const step = (input.stepPerSide ?? 5) * 2;
	if (input.workingWeight <= bar) return [];
	const repsFor = (weight: number) => {
		const ratio = weight / input.workingWeight;
		if (ratio >= 0.85) return 1;
		if (ratio >= 0.7) return 3;
		if (ratio >= 0.5) return 5;
		return 8;
	};
	const sets: PerformedSet[] = [];
	for (let weight = bar; weight < input.workingWeight * 0.92; weight += step) {
		sets.push({ weight, reps: repsFor(weight) });
	}
	return sets;
}
