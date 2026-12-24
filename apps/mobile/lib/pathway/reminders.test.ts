import assert from "node:assert/strict";
import { test } from "node:test";

import {
	draftFromReminder,
	dueReminders,
	exportReminders,
	planReminders,
	reminderStates,
	reminderWhenText,
	validateReminderDraft,
	type PathwayReminder,
} from "./reminders.ts";

const reminder = (
	overrides: Partial<PathwayReminder> & { id: string; after_days: number },
): PathwayReminder => ({
	pathway_id: "pathway-a",
	label: `Rappel ${overrides.id}`,
	note: null,
	done_on: null,
	...overrides,
});

const START = "2026-12-01";
const format = (day: string) => day.slice(5);

test("a reminder is due from its day after the start on, until it is done", () => {
	const reminders = [
		reminder({ id: "c", after_days: 41 }),
		reminder({ id: "a", after_days: 0 }),
		reminder({ id: "b", after_days: 7, done_on: "2026-12-09" }),
		reminder({ id: "d", after_days: 14 }),
	];
	const states = reminderStates(reminders, START, "2026-12-15");
	assert.deepEqual(
		states.map((state) => [state.reminder.id, state.day, state.status]),
		[
			["a", "2026-12-01", "due"],
			["b", "2026-12-08", "done"],
			["d", "2026-12-15", "due"],
			["c", "2027-01-11", "upcoming"],
		],
	);
	assert.deepEqual(
		dueReminders(reminders, START, "2026-12-15").map((s) => s.reminder.id),
		["a", "d"],
	);
	assert.deepEqual(
		dueReminders(reminders, START, "2026-12-14").map((s) => s.reminder.id),
		["a"],
		"the day before, not yet",
	);
});

test("before the pathway starts, nothing is due and no reminder has a day", () => {
	const reminders = [reminder({ id: "a", after_days: 0 })];
	assert.deepEqual(dueReminders(reminders, null, "2026-12-15"), []);
	const [state] = reminderStates(reminders, null, "2026-12-15");
	assert.equal(state.day, null);
	assert.equal(state.status, "upcoming");
	assert.equal(
		reminderWhenText(state, "2026-12-15", format),
		"Jour 1 du programme",
	);
});

test("when a reminder stands, in words", () => {
	const text = (r: PathwayReminder, today: string) =>
		reminderWhenText(reminderStates([r], START, today)[0], today, format);
	const r = reminder({ id: "a", after_days: 14 });
	assert.equal(text(r, "2026-12-15"), "Aujourd’hui");
	assert.equal(text(r, "2026-12-20"), "Depuis le 12-15");
	assert.equal(text(r, "2026-12-14"), "Le 12-15 · dans 1 jour");
	assert.equal(text(r, "2026-12-10"), "Le 12-15 · dans 5 jours");
	assert.equal(
		text({ ...r, done_on: "2026-12-16" }, "2026-12-20"),
		"Fait le 12-16",
	);
});

test("the form counts the pathway's days from 1, as the pathway screen", () => {
	assert.deepEqual(
		validateReminderDraft({ day: "43", label: " Bilan ", note: "  " }),
		{ ok: true, values: { after_days: 42, label: "Bilan", note: null } },
	);
	assert.deepEqual(
		draftFromReminder({ after_days: 42, label: "Bilan", note: null }),
		{
			day: "43",
			label: "Bilan",
			note: "",
		},
	);
	for (const day of ["", "0", "1,5", "abc", "4000"]) {
		const result = validateReminderDraft({ day, label: "Bilan", note: "" });
		assert.equal(result.ok, false, day);
		if (!result.ok) assert.equal(result.field, "day");
	}
	const noLabel = validateReminderDraft({ day: "1", label: " ", note: "" });
	assert.ok(!noLabel.ok && noLabel.field === "label");
	const longNote = validateReminderDraft({
		day: "1",
		label: "Bilan",
		note: "x".repeat(1001),
	});
	assert.ok(!longNote.ok && longNote.field === "note");
});

test("the export writes reminders by day with the import's keys, empty ones left out", () => {
	assert.deepEqual(
		exportReminders([
			reminder({ id: "b", after_days: 83, label: "Rappel B", note: "Note B" }),
			reminder({
				id: "a",
				after_days: 41,
				label: "Rappel A",
				done_on: "2027-01-12",
			}),
		]),
		[
			{ after_days: 41, label: "Rappel A", done_on: "2027-01-12" },
			{ after_days: 83, label: "Rappel B", note: "Note B" },
		],
	);
});

test("an import adds the reminders a pathway does not have, and leaves the others", () => {
	let next = 0;
	const newId = () => `new-${++next}`;
	const rows = planReminders(
		[
			{ after_days: 41, label: "Rappel A" },
			{ after_days: 83, label: " rappel b ", note: " Note B " },
			{ after_days: 83, label: "Rappel B" },
			{ after_days: 90, label: "Rappel C", done_on: "2027-03-01" },
		],
		[{ after_days: 41, label: "rappel a" }],
		"pathway-a",
		newId,
	);
	assert.deepEqual(rows, [
		{
			id: "new-1",
			pathway_id: "pathway-a",
			after_days: 83,
			label: "rappel b",
			note: "Note B",
			done_on: null,
		},
		{
			id: "new-2",
			pathway_id: "pathway-a",
			after_days: 90,
			label: "Rappel C",
			note: null,
			done_on: "2027-03-01",
		},
	]);
	assert.deepEqual(planReminders(null, [], "pathway-a", newId), []);
});
