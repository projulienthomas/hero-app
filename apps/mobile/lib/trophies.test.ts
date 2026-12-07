import assert from "node:assert/strict";
import { test } from "node:test";

import {
	levelName,
	NEW_TROPHY_TITLE,
	trophyName,
	trophyTitle,
} from "./trophies.ts";

test("each tier has a French name", () => {
	assert.equal(levelName("silver"), "argent");
	assert.equal(levelName("gold"), "or");
	assert.equal(levelName("platinum"), "platine");
	assert.equal(levelName("diamond"), "diamant");
	assert.equal(levelName("master"), "maître");
	assert.equal(levelName("grand master"), "grand maître");
	assert.equal(levelName("challenger"), "challenger");
});

test("an unknown tier is printed as is", () => {
	assert.equal(levelName("bronze"), "bronze");
});

test("« de » is elided before a vowel", () => {
	assert.equal(trophyName("silver"), "trophée d’argent");
	assert.equal(trophyName("gold"), "trophée d’or");
	assert.equal(trophyName("platinum"), "trophée de platine");
	assert.equal(trophyName("grand master"), "trophée de grand maître");
});

test("the title starts with a capital", () => {
	assert.equal(trophyTitle("gold"), "Trophée d’or");
	assert.equal(trophyTitle("diamond"), "Trophée de diamant");
});

test("the new trophy title keeps « ! » on its line", () => {
	assert.equal(NEW_TROPHY_TITLE, "Nouveau trophée ! 🏆");
	assert.ok(!NEW_TROPHY_TITLE.includes(" !"));
});
