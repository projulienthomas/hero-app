// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmsDeletion } from "./deletion.ts";

test("only the word confirms the deletion", () => {
	assert.equal(confirmsDeletion("SUPPRIMER"), true);
	assert.equal(confirmsDeletion("  supprimer "), true);
	assert.equal(confirmsDeletion("Supprimer"), true);
	assert.equal(confirmsDeletion(""), false);
	assert.equal(confirmsDeletion("SUPPRIME"), false);
	assert.equal(confirmsDeletion("SUPPRIMER MON COMPTE"), false);
	assert.equal(confirmsDeletion("oui"), false);
});
