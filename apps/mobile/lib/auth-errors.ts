// What a failed sign-in or sign-up tells the user. The auth provider returns Supabase's messages, in
// English for developers; a cancelled Apple or Google sheet says nothing. Pure, unit-tested with
// `npm test`.
import { errorMessage } from "./errors.ts";

/** What the auth provider returns when the user backed out of a sign-in: nothing to show */
export const AUTH_CANCELED = "Sign in canceled";

/**
 * Why an OAuth browser session (Google) brought no session: AUTH_CANCELED when the user closed the
 * sheet or refused on the provider's consent page, a failure otherwise, and null for a redirect to read
 * for a code or tokens. `params` are the redirect's query and hash parameters.
 */
export function oauthFailure(
	type: string,
	params: Record<string, string> = {},
): string | null {
	if (type === "cancel" || type === "dismiss") return AUTH_CANCELED;
	if (type !== "success") return `OAuth sign-in failed (${type})`;
	if (params.error === "access_denied") return AUTH_CANCELED;
	if (params.error) {
		return `OAuth sign-in failed: ${params.error_description ?? params.error}`;
	}
	return null;
}

/** French message for an auth error, or null when there is nothing to say (cancelled by the user) */
export function authErrorText(
	error: string | null | undefined,
	fallback: string,
): string | null {
	if (!error) return null;
	if (error === AUTH_CANCELED) return null;
	if (/invalid login credentials/i.test(error)) {
		return "E-mail ou mot de passe incorrect.";
	}
	if (/email not confirmed/i.test(error)) {
		return "Confirme d’abord ton adresse e-mail avec le lien reçu.";
	}
	if (/already (registered|exists)/i.test(error)) {
		return "Un compte existe déjà avec cet e-mail. Connecte-toi.";
	}
	if (/rate limit|too many/i.test(error)) {
		return "Trop de tentatives. Réessaie dans quelques minutes.";
	}
	return errorMessage(new Error(error), fallback);
}
