// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { authErrorText } from "./auth-errors.ts";

const fallback = "Connexion impossible. Réessaie.";

test("a failed sign-in says why, in French", () => {
	assert.equal(
		authErrorText("Invalid login credentials", fallback),
		"E-mail ou mot de passe incorrect.",
	);
	assert.equal(
		authErrorText("Email not confirmed", fallback),
		"Confirme d’abord ton adresse e-mail avec le lien reçu.",
	);
	assert.equal(
		authErrorText("User already registered", fallback),
		"Un compte existe déjà avec cet e-mail. Connecte-toi.",
	);
	assert.equal(
		authErrorText("Email rate limit exceeded", fallback),
		"Trop de tentatives. Réessaie dans quelques minutes.",
	);
	assert.equal(
		authErrorText("Network request failed", fallback),
		"Pas de connexion. Réessaie quand tu as du réseau.",
	);
	assert.equal(authErrorText("Something else", fallback), fallback);
});

test("no error, or a sheet cancelled by the user, says nothing", () => {
	assert.equal(authErrorText(null, fallback), null);
	assert.equal(authErrorText("Sign in canceled", fallback), null);
	assert.equal(
		authErrorText("OAuth sign-in was canceled or failed", fallback),
		null,
	);
});
