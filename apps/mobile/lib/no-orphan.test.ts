import assert from "node:assert/strict";
import { test } from "node:test";

import { noOrphan } from "./no-orphan.ts";

test("noOrphan keeps the last word with the word before it", () => {
	assert.equal(
		noOrphan("« Douleur » à 3 ou moins au moins 10 jours sur 14"),
		"« Douleur » à 3 ou moins au moins 10 jours sur\u00a014",
	);
	assert.equal(
		noOrphan("Au moins 2 sur 3 : 0 sur 3 rempli, 2 requis"),
		"Au moins 2 sur 3 : 0 sur 3 rempli, 2\u00a0requis",
	);
});

test("noOrphan leaves a single word as it is", () => {
	assert.equal(noOrphan("Valider"), "Valider");
});
