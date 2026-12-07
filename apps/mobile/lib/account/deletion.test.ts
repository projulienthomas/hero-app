// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmsDeletion } from "./deletion.ts";
import { leaveDevice } from "./leave-device.ts";

test("only the word confirms the deletion", () => {
	assert.equal(confirmsDeletion("SUPPRIMER"), true);
	assert.equal(confirmsDeletion("  supprimer "), true);
	assert.equal(confirmsDeletion("Supprimer"), true);
	assert.equal(confirmsDeletion(""), false);
	assert.equal(confirmsDeletion("SUPPRIME"), false);
	assert.equal(confirmsDeletion("SUPPRIMER MON COMPTE"), false);
	assert.equal(confirmsDeletion("oui"), false);
});

test("a failing sign-out after the deletion still forgets the session and clears the device", async () => {
	const done: string[] = [];
	await leaveDevice({
		signOut: async () => {
			throw new Error("Network request failed");
		},
		forgetSession: async () => {
			done.push("session");
		},
		clearDevice: () => {
			done.push("device");
		},
	});
	assert.deepEqual(done, ["session", "device"]);
});

test("a failing removal of the stored session still clears the device", async () => {
	const done: string[] = [];
	await leaveDevice({
		signOut: async () => ({ error: null }),
		forgetSession: async () => {
			throw new Error("Keychain");
		},
		clearDevice: () => {
			done.push("device");
		},
	});
	assert.deepEqual(done, ["device"]);
});
