// What the edit forms share: a problem tied to the field it concerns, the number typed in a field,
// and whether a form changed since it was loaded. Pure, unit-tested with `npm test`.

/** A validation problem, in French, shown under the field it concerns */
export type FieldIssue<F extends string = string> = {
	field: F;
	message: string;
};

/** The message of the first problem of a field, or null */
export function issueFor<F extends string>(
	issues: FieldIssue<F>[],
	field: F,
): string | null {
	return issues.find((issue) => issue.field === field)?.message ?? null;
}

/** "12,5" and "12.5" are both accepted; empty input is null, invalid input is NaN */
export function parseOptional(value: string): number | null {
	if (value.trim() === "") return null;
	return Number(value.replace(",", "."));
}

/**
 * Whether two states of a form hold the same values. Forms keep plain data (texts, numbers,
 * booleans, arrays, objects), so their JSON is enough; key order follows how the state was built.
 */
export function isSameForm(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}
