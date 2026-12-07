// What a failed sign-in or sign-up tells the user. The auth provider returns Supabase's messages, in
// English for developers; a cancelled Apple or Google sheet says nothing. Pure, unit-tested with
// `npm test`.
import { errorMessage } from "./errors.ts";

/** French message for an auth error, or null when there is nothing to say (cancelled by the user) */
export function authErrorText(
	error: string | null | undefined,
	fallback: string,
): string | null {
	if (!error) return null;
	if (/cancel/i.test(error)) return null;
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
