import assert from "node:assert/strict";
import { test } from "node:test";

import { noteBlocks } from "./note-blocks.ts";

test("a label line becomes a title with its text under it", () => {
	assert.deepEqual(
		noteBlocks("Objectif : faire A.\n\nDurée indicative : 2 semaines."),
		[
			{ kind: "title", text: "Objectif" },
			{ kind: "paragraph", text: "faire A." },
			{ kind: "title", text: "Durée indicative" },
			{ kind: "paragraph", text: "2 semaines." },
		],
	);
});

test("a label alone is a title", () => {
	assert.deepEqual(noteBlocks("Chaque jour :\n- Exercice A\n- Exercice B"), [
		{ kind: "title", text: "Chaque jour" },
		{ kind: "list", items: ["Exercice A", "Exercice B"] },
	]);
});

test("bullets in a row make one list, any bullet sign", () => {
	assert.deepEqual(noteBlocks("- A\n• B\n* C\nTexte\n- D"), [
		{ kind: "list", items: ["A", "B", "C"] },
		{ kind: "paragraph", text: "Texte" },
		{ kind: "list", items: ["D"] },
	]);
});

test("a sentence holding a colon stays a paragraph", () => {
	const sentences = [
		"Le soir, si besoin : une pause.",
		"à faire : rien",
		"Une phrase bien plus longue que six mots avant : la suite",
		"Voir (étape 2) : plus tard",
	];
	for (const sentence of sentences) {
		assert.deepEqual(noteBlocks(sentence), [
			{ kind: "paragraph", text: sentence },
		]);
	}
});

test("empty notes have no block", () => {
	assert.deepEqual(noteBlocks(null), []);
	assert.deepEqual(noteBlocks("\n  \n- \n"), []);
});
