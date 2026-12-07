// A trophy's tier in French, wherever it is printed: « argent », « Trophée d’or », « trophée de platine ».
// The tiers are the trophy_type enum of the database. Pure, unit-tested with `npm test`.

/** The tiers of trophy_type, from the first to the last */
export type TrophyTier =
	| "silver"
	| "gold"
	| "platinum"
	| "diamond"
	| "master"
	| "grand master"
	| "challenger";

const NAMES: Record<TrophyTier, string> = {
	silver: "argent",
	gold: "or",
	platinum: "platine",
	diamond: "diamant",
	master: "maître",
	"grand master": "grand maître",
	challenger: "challenger",
};

/** The tier's name in French, lowercase: « argent », « grand maître »; an unknown tier is printed as is */
export function levelName(tier: string): string {
	return NAMES[tier as TrophyTier] ?? tier;
}

/** « trophée d’or », « trophée de platine », for the middle of a sentence */
export function trophyName(tier: string): string {
	const name = levelName(tier);
	return /^[aeiouyâàéèêîïôû]/i.test(name)
		? `trophée d’${name}`
		: `trophée de ${name}`;
}

/** « Trophée d’or », « Trophée de platine », for a title or a list */
export function trophyTitle(tier: string): string {
	const name = trophyName(tier);
	return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The title of the alert of a trophy won: a narrow no-break space keeps « ! » on the line */
export const NEW_TROPHY_TITLE = "Nouveau trophée ! 🏆";
