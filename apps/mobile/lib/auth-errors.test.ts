// Run with `npm test` in apps/mobile (Node's test runner, TypeScript stripped natively).
import assert from "node:assert/strict";
import { test } from "node:test";

import { AUTH_CANCELED, authErrorText, oauthFailure } from "./auth-errors.ts";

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
	assert.equal(authErrorText(AUTH_CANCELED, fallback), null);
	assert.equal(authErrorText(oauthFailure("cancel"), fallback), null);
	assert.equal(authErrorText(oauthFailure("dismiss"), fallback), null);
	// Refused on Google's consent page: Supabase redirects with error=access_denied
	assert.equal(
		authErrorText(
			oauthFailure("success", {
				error: "access_denied",
				error_description: "The user denied access",
			}),
			fallback,
		),
		null,
	);
});

test("a Google sign-in that failed says so instead of passing for a cancel", () => {
	assert.equal(authErrorText(oauthFailure("locked"), fallback), fallback);
	assert.equal(
		authErrorText(
			oauthFailure("success", {
				error: "server_error",
				error_description: "Unable to exchange external code",
			}),
			fallback,
		),
		fallback,
	);
	// A redirect with a code or tokens is read by the provider
	assert.equal(oauthFailure("success", { code: "abc" }), null);
});
