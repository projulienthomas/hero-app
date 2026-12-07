// Account deletion (docs/adr/0009-account-deletion.md): what the lifter types to confirm it. Pure,
// unit-tested with `npm test`.

/** The word to type before the account is deleted */
export const DELETION_WORD = "SUPPRIMER";

/** The typed text confirms the deletion: the word, whatever its case and the spaces around it */
export function confirmsDeletion(typed: string): boolean {
	return typed.trim().toLocaleUpperCase("fr") === DELETION_WORD;
}
