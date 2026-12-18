// Keeps the last word of a short text on the same line as the word before it: the last space becomes a
// no-break space, so a line never ends with « 14 » alone under « au moins 10 jours sur ». Only for
// display: the words, and what VoiceOver reads, stay the same.
export function noOrphan(text: string) {
	return text.replace(/ (\S+)$/, "\u00a0$1");
}
