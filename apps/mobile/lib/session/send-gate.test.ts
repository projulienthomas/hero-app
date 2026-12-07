// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createSendGate } from "./send-gate.ts";

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe("send gate", () => {
	test("an automatic send is dropped while one runs", async () => {
		const gate = createSendGate();
		const first = deferred<string>();
		const running = gate.tryRun(() => first.promise);
		assert.ok(running);
		assert.equal(gate.isRunning, true);
		assert.equal(
			gate.tryRun(async () => "second"),
			null,
		);
		first.resolve("first");
		assert.equal(await running, "first");
		assert.equal(gate.isRunning, false);
	});

	test("finishing waits for the send in flight, then sends what is left", async () => {
		const gate = createSendGate();
		const order: string[] = [];
		const automatic = deferred<void>();
		gate.tryRun(async () => {
			await automatic.promise;
			order.push("automatic");
		});
		const finishing = gate.runAfter(async () => {
			order.push("finish");
			return ["trophy"];
		});
		// Nothing runs beside the send in flight
		await Promise.resolve();
		assert.deepEqual(order, []);
		automatic.resolve();
		assert.deepEqual(await finishing, ["trophy"]);
		assert.deepEqual(order, ["automatic", "finish"]);
	});

	test("a failed send in flight does not stop finishing", async () => {
		const gate = createSendGate();
		const automatic = deferred<void>();
		const running = gate.tryRun(() => automatic.promise);
		const finishing = gate.runAfter(async () => "sent");
		automatic.reject(new Error("Pas de réseau"));
		await assert.rejects(running as Promise<void>);
		assert.equal(await finishing, "sent");
	});

	test("finishing runs at once when nothing is in flight", async () => {
		const gate = createSendGate();
		assert.equal(await gate.runAfter(async () => 1), 1);
		assert.equal(gate.isRunning, false);
	});
});
