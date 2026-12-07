// One send of a guided session at a time (ADR-0002). The automatic sends (a slot done, the app back in
// the foreground) are dropped while one runs: it picks up the next change on its own. Finishing must
// not be dropped: it waits for the send in flight, then sends what is left. Pure, unit-tested with
// `npm test`.

export type SendGate = {
	/** True while a send runs */
	readonly isRunning: boolean;
	/** Runs `task` unless a send is running; null when it was dropped */
	tryRun<T>(task: () => Promise<T>): Promise<T> | null;
	/** Waits for the send in flight (and any started meanwhile), then runs `task` */
	runAfter<T>(task: () => Promise<T>): Promise<T>;
};

export function createSendGate(): SendGate {
	let inFlight: Promise<unknown> | null = null;

	const start = <T>(task: () => Promise<T>): Promise<T> => {
		const running = task();
		inFlight = running;
		const clear = () => {
			if (inFlight === running) inFlight = null;
		};
		running.then(clear, clear);
		return running;
	};

	return {
		get isRunning() {
			return inFlight !== null;
		},
		tryRun(task) {
			return inFlight ? null : start(task);
		},
		async runAfter(task) {
			while (inFlight) {
				// Its failure is its own caller's: this one only waits for it to end
				await inFlight.catch(() => {});
			}
			return start(task);
		},
	};
}
