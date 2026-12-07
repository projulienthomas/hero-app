// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createTapGuard } from "./tap-guard.ts";

describe("tap guard", () => {
	test("a second tap is refused until the first one ends", () => {
		const guard = createTapGuard();
		assert.equal(guard.take(), true);
		assert.equal(guard.take(), false);
		assert.equal(guard.isTaken, true);
		guard.release();
		assert.equal(guard.take(), true);
	});
});
