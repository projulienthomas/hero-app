// A long note (a stage's, a slot's) laid out without a Markdown library: a line that starts with a short
// label and « : » becomes a section title (its text, when it has some, a paragraph under it), lines that
// start with « - », « • » or « * » become a list, every other line a paragraph. Pure, unit-tested with
// `npm test`; rendered by components/note-text.tsx.

export type NoteBlock =
	| { kind: "title"; text: string }
	| { kind: "paragraph"; text: string }
	| { kind: "list"; items: string[] };

const BULLET = /^[-•*]\s+(.*)$/;
// « Label : text » or « Label: »; the label is checked by isLabel
const LABELLED = /^([^:]+?)\s*:\s*(.*)$/;

// A short label, not a sentence that happens to hold a colon: it starts with a capital letter, has at most
// six words and no sentence punctuation
function isLabel(text: string): boolean {
	return (
		text.length <= 40 &&
		/^\p{Lu}/u.test(text) &&
		!/[.!?;,()«»"]/.test(text) &&
		text.split(/\s+/).length <= 6
	);
}

export function noteBlocks(note: string | null | undefined): NoteBlock[] {
	const blocks: NoteBlock[] = [];
	for (const raw of (note ?? "").split(/\r?\n/)) {
		const line = raw.trim();
		// A bullet sign alone is an empty item
		if (line === "" || /^[-•*]$/.test(line)) continue;
		const bullet = BULLET.exec(line);
		if (bullet) {
			const item = bullet[1].trim();
			if (item === "") continue;
			const previous = blocks.at(-1);
			if (previous?.kind === "list") previous.items.push(item);
			else blocks.push({ kind: "list", items: [item] });
			continue;
		}
		const labelled = LABELLED.exec(line);
		if (labelled && isLabel(labelled[1])) {
			blocks.push({ kind: "title", text: labelled[1] });
			if (labelled[2].trim() !== "")
				blocks.push({ kind: "paragraph", text: labelled[2].trim() });
			continue;
		}
		blocks.push({ kind: "paragraph", text: line });
	}
	return blocks;
}
