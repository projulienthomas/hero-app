// A guard against a double tap on a button that asks in an alert, then writes: the second tap must
// neither stack a second alert nor run the write twice. A screen keeps one in a ref, takes it on the
// tap and releases it when the alert is cancelled or the write ends. Pure, unit-tested with `npm test`.

export type TapGuard = {
	/** Takes the guard: false when it is already taken (a second tap) */
	take(): boolean;
	release(): void;
	readonly isTaken: boolean;
};

export function createTapGuard(): TapGuard {
	let taken = false;
	return {
		take() {
			if (taken) return false;
			taken = true;
			return true;
		},
		release() {
			taken = false;
		},
		get isTaken() {
			return taken;
		},
	};
}
