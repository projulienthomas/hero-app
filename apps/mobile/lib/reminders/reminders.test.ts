import assert from "node:assert/strict";
import { test } from "node:test";

import { dayKeyOf } from "../journal/dates.ts";
import type { ActiveDay, SessionFact } from "../pathway/model.ts";
import {
	DEFAULT_REMINDER_SETTINGS,
	journalMessage,
	parseReminderSettings,
	planReminders,
	planSignature,
	remindersText,
	sessionsMessage,
	type ReminderSettings,
	type ReminderState,
} from "./plan.ts";

// Monday 7 December 2026, 7:00 on the device
const MONDAY_7AM = () => new Date(2026, 11, 7, 7, 0);

function day(overrides: Partial<ActiveDay> = {}): ActiveDay {
	return {
		id: "day-a",
		name: "Jour A",
		programId: "program-1",
		programName: "Programme 1",
		cadence: "per_day",
		count: 1,
		minGapHours: null,
		activeSince: null,
		...overrides,
	};
}

let sessionId = 0;
function session(at: Date, dayId = "day-a", done = true): SessionFact {
	sessionId += 1;
	return {
		id: `session-${sessionId}`,
		programDayId: dayId,
		day: dayKeyOf(at),
		at: at.getTime(),
		done,
	};
}

function state(overrides: Partial<ReminderState> = {}): ReminderState {
	return { days: [], sessions: [], indicators: [], entries: [], ...overrides };
}

function settings(
	sessions: boolean,
	journal: boolean,
	times: { sessions?: [number, number]; journal?: [number, number] } = {},
): ReminderSettings {
	const [sessionsHour, sessionsMinute] = times.sessions ?? [9, 0];
	const [journalHour, journalMinute] = times.journal ?? [20, 30];
	return {
		sessions: { enabled: sessions, hour: sessionsHour, minute: sessionsMinute },
		journal: { enabled: journal, hour: journalHour, minute: journalMinute },
	};
}

const days = (plan: { day: string }[]) => plan.map((reminder) => reminder.day);

test("reminders are off by default", () => {
	const plan = planReminders(
		DEFAULT_REMINDER_SETTINGS,
		state({
			days: [day()],
			indicators: [{ id: "indicator-a", cadence: "daily" }],
		}),
		MONDAY_7AM(),
	);
	assert.deepEqual(plan, []);
});

test("nothing expected: no sessions reminder, no journal without indicators", () => {
	const plan = planReminders(
		settings(true, true),
		state({ days: [day({ cadence: "free", count: null })] }),
		MONDAY_7AM(),
	);
	assert.deepEqual(plan, []);
});

test("a day expected daily is reminded each of the next seven days at the chosen time", () => {
	const plan = planReminders(
		settings(true, false),
		state({ days: [day()] }),
		MONDAY_7AM(),
	);
	assert.deepEqual(days(plan), [
		"2026-12-07",
		"2026-12-08",
		"2026-12-09",
		"2026-12-10",
		"2026-12-11",
		"2026-12-12",
		"2026-12-13",
	]);
	for (const reminder of plan) {
		const date = new Date(reminder.at);
		assert.equal(dayKeyOf(date), reminder.day);
		assert.equal(date.getHours(), 9);
		assert.equal(date.getMinutes(), 0);
		assert.equal(reminder.url, "/");
		assert.equal(reminder.id, `reminder:sessions:${reminder.day}`);
	}
	assert.equal(plan[0].title, "Séance du jour");
	assert.equal(plan[0].body, "« Jour A » est prévu aujourd'hui.");
});

test("everything done today: no reminder today, the next days still", () => {
	const plan = planReminders(
		settings(true, false),
		state({
			days: [day({ count: 2 })],
			sessions: [
				session(new Date(2026, 11, 7, 6, 0)),
				session(new Date(2026, 11, 7, 6, 30)),
			],
		}),
		MONDAY_7AM(),
	);
	assert.equal(plan[0].day, "2026-12-08");
	assert.equal(plan.length, 6);
	assert.equal(plan[0].body, "« Jour A » : 0 sur 2 aujourd'hui.");
});

test("partly done today: the reminder says how far the day is", () => {
	const plan = planReminders(
		settings(true, false),
		state({
			days: [day({ count: 2 })],
			sessions: [
				session(new Date(2026, 11, 7, 6, 0)),
				// Started and not finished: does not count
				session(new Date(2026, 11, 7, 6, 40), "day-a", false),
			],
		}),
		MONDAY_7AM(),
	);
	assert.equal(plan[0].day, "2026-12-07");
	assert.equal(plan[0].body, "« Jour A » : 1 sur 2 aujourd'hui.");
});

test("several days due are named together", () => {
	const plan = planReminders(
		settings(true, false),
		state({
			days: [
				day({ id: "a", name: "Jour A" }),
				day({ id: "b", name: "Jour B" }),
				day({ id: "c", name: "Jour C", cadence: "per_week", count: 2 }),
			],
		}),
		MONDAY_7AM(),
	);
	assert.equal(plan[0].title, "Séances du jour");
	assert.equal(
		plan[0].body,
		"Prévu aujourd'hui : « Jour A », « Jour B » et « Jour C ».",
	);
	const four = sessionsMessage(
		["A", "B", "C", "D"].map((name) => ({
			dayId: name,
			name,
			programName: "Programme 1",
			cadence: "per_day" as const,
			count: 1,
			status: "due" as const,
			doneToday: 0,
			targetToday: 1,
			doneWeek: 0,
			targetWeek: null,
			availableAt: null,
			inProgressId: null,
		})),
	);
	assert.equal(four.body, "Prévu aujourd'hui : « A », « B » et 2 autres.");
});

test("a weekly day is reminded until the week's sessions are done, then next week", () => {
	// Wednesday 9 December, three sessions done since Monday
	const now = new Date(2026, 11, 9, 7, 0);
	const weekly = day({ cadence: "per_week", count: 3 });
	const plan = planReminders(
		settings(true, false),
		state({
			days: [weekly],
			sessions: [
				session(new Date(2026, 11, 7, 18, 0)),
				session(new Date(2026, 11, 8, 18, 0)),
				session(new Date(2026, 11, 9, 6, 0)),
			],
		}),
		now,
	);
	assert.deepEqual(days(plan), ["2026-12-14", "2026-12-15"]);
	assert.equal(plan[0].body, "« Jour A » : 0 sur 3 cette semaine.");

	const partly = planReminders(
		settings(true, false),
		state({
			days: [weekly],
			sessions: [session(new Date(2026, 11, 7, 18, 0))],
		}),
		now,
	);
	assert.equal(partly[0].day, "2026-12-09");
	assert.equal(partly[0].body, "« Jour A » : 1 sur 3 cette semaine.");
});

test("a weekly day is reminded on its turns, spread over the week, and while it is behind", () => {
	const twice = day({ cadence: "per_week", count: 2 });
	// Nothing done: Monday's turn stays due every day until it is done
	const behind = planReminders(
		settings(true, false),
		state({ days: [twice] }),
		MONDAY_7AM(),
	);
	assert.deepEqual(days(behind).slice(0, 3), [
		"2026-12-07",
		"2026-12-08",
		"2026-12-09",
	]);

	// Monday's session done: silent until Thursday, the second turn
	const onPace = planReminders(
		settings(true, false),
		state({ days: [twice], sessions: [session(new Date(2026, 11, 7, 6, 0))] }),
		MONDAY_7AM(),
	);
	assert.equal(onPace[0].day, "2026-12-10");
});

test("a minimum delay skips the days it covers and moves the reminder to when it ends", () => {
	const plan = planReminders(
		settings(true, false),
		state({
			days: [day({ cadence: "per_week", count: 3, minGapHours: 48 })],
			// Monday 6:00: available again on Wednesday at 6:00
			sessions: [session(new Date(2026, 11, 7, 6, 0))],
		}),
		MONDAY_7AM(),
	);
	assert.equal(plan[0].day, "2026-12-09");
	assert.equal(new Date(plan[0].at).getHours(), 9);

	// Monday 10:15 with 24 h: Tuesday's 9:00 reminder waits until 10:15
	const moved = planReminders(
		settings(true, false),
		state({
			days: [day({ cadence: "per_week", count: 7, minGapHours: 24 })],
			sessions: [session(new Date(2026, 11, 7, 10, 15))],
		}),
		new Date(2026, 11, 7, 11, 0),
	);
	assert.equal(moved[0].day, "2026-12-08");
	const at = new Date(moved[0].at);
	assert.deepEqual([at.getHours(), at.getMinutes()], [10, 15]);

	// Available again at 23:00 only: no reminder that day
	const late = planReminders(
		settings(true, false),
		state({
			days: [day({ cadence: "per_week", count: 3, minGapHours: 24 })],
			sessions: [session(new Date(2026, 11, 7, 23, 0))],
		}),
		new Date(2026, 11, 7, 23, 30),
	);
	assert.equal(late[0].day, "2026-12-09");
});

test("a day that becomes active later is not reminded before", () => {
	const plan = planReminders(
		settings(true, false),
		state({ days: [day({ activeSince: "2026-12-10" })] }),
		MONDAY_7AM(),
	);
	assert.equal(plan[0].day, "2026-12-10");
	assert.equal(plan.length, 4);
});

test("the journal is reminded only on days it is not complete", () => {
	const indicators = [
		{ id: "indicator-a", cadence: "daily" as const },
		{ id: "indicator-b", cadence: "daily" as const },
		{ id: "indicator-c", cadence: "daily" as const },
	];
	const value = (id: string, entry_date: string) => ({
		indicator_id: id,
		entry_date,
		value_number: 1,
		value_text: null,
	});

	const full = planReminders(
		settings(false, true),
		state({
			indicators,
			entries: indicators.map((indicator) => value(indicator.id, "2026-12-07")),
		}),
		MONDAY_7AM(),
	);
	assert.equal(full[0].day, "2026-12-08");
	assert.equal(full.length, 6);
	assert.equal(full[0].url, "/journal");
	assert.equal(full[0].body, "Quelques instants pour noter ta journée.");
	const at = new Date(full[0].at);
	assert.deepEqual([at.getHours(), at.getMinutes()], [20, 30]);

	const partly = planReminders(
		settings(false, true),
		state({ indicators, entries: [value("indicator-a", "2026-12-07")] }),
		MONDAY_7AM(),
	);
	assert.equal(partly[0].day, "2026-12-07");
	assert.equal(partly[0].body, "Il reste 2 indicateurs à noter aujourd'hui.");
	assert.equal(
		journalMessage({ filled: 2, total: 3 }).body,
		"Il reste un indicateur à noter aujourd'hui.",
	);

	// A weekly indicator noted on Monday counts for its whole week
	const weekly = planReminders(
		settings(false, true),
		state({
			indicators: [{ id: "indicator-w", cadence: "weekly" }],
			entries: [value("indicator-w", "2026-12-07")],
		}),
		MONDAY_7AM(),
		{ days: 9 },
	);
	assert.deepEqual(days(weekly), ["2026-12-14", "2026-12-15"]);
});

test("a time already passed today starts tomorrow", () => {
	const plan = planReminders(
		settings(true, true),
		state({
			days: [day()],
			indicators: [{ id: "indicator-a", cadence: "daily" }],
		}),
		new Date(2026, 11, 7, 21, 0),
	);
	assert.equal(plan[0].day, "2026-12-08");
	assert.equal(plan[0].kind, "sessions");
	assert.equal(plan.length, 12);
	// In time order: each day's sessions reminder, then its journal
	assert.deepEqual(
		plan.slice(0, 2).map((reminder) => reminder.kind),
		["sessions", "journal"],
	);
	// Less than a minute ahead is too close to schedule
	const close = planReminders(
		settings(true, false),
		state({ days: [day()] }),
		new Date(2026, 11, 7, 8, 59, 30),
	);
	assert.equal(close[0].day, "2026-12-08");
});

test("reminders keep their local time across a change of hour", () => {
	// Europe/Paris and Auckland change hour on these weeks; UTC does not: 9:00 stays 9:00
	for (const now of [new Date(2027, 2, 25, 7, 0), new Date(2027, 3, 2, 7, 0)]) {
		const plan = planReminders(
			settings(true, false),
			state({ days: [day()] }),
			now,
		);
		assert.equal(plan.length, 7);
		for (const reminder of plan) {
			assert.equal(new Date(reminder.at).getHours(), 9);
		}
	}
});

test("after a change of time zone, the plan is made again in the new local time", () => {
	const previous = process.env.TZ;
	try {
		const instant = Date.UTC(2026, 11, 7, 6, 0);
		const zones = ["America/New_York", "Asia/Tokyo"];
		const plans = zones.map((zone) => {
			process.env.TZ = zone;
			const plan = planReminders(
				settings(true, false),
				state({ days: [day()] }),
				new Date(instant),
			);
			return plan.map((reminder) => {
				const date = new Date(reminder.at);
				return { day: reminder.day, hour: date.getHours(), at: reminder.at };
			});
		});
		// 1:00 on Monday in New York: today's 9:00 is still ahead
		assert.equal(plans[0][0].day, "2026-12-07");
		// 15:00 on Monday in Tokyo: today's 9:00 has passed
		assert.equal(plans[1][0].day, "2026-12-08");
		for (const plan of plans) {
			for (const reminder of plan) assert.equal(reminder.hour, 9);
		}
		assert.notEqual(plans[0][1].at, plans[1][0].at);
	} finally {
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	}
});

test("never more than the cap, the earliest first", () => {
	const plan = planReminders(
		settings(true, true),
		state({
			days: [day()],
			indicators: [{ id: "indicator-a", cadence: "daily" }],
		}),
		MONDAY_7AM(),
		{ days: 60 },
	);
	assert.equal(plan.length, 40);
	assert.ok(plan.length <= 64);
	for (let index = 1; index < plan.length; index++) {
		assert.ok(plan[index].at > plan[index - 1].at);
	}
	assert.equal(plan[0].day, "2026-12-07");
	assert.equal(
		planReminders(
			settings(true, true),
			state({
				days: [day()],
				indicators: [{ id: "indicator-a", cadence: "daily" }],
			}),
			MONDAY_7AM(),
			{ days: 60, max: 64 },
		).length,
		64,
	);
});

test("the plan changes its signature when a session is done", () => {
	const before = planReminders(
		settings(true, false),
		state({ days: [day()] }),
		MONDAY_7AM(),
	);
	const after = planReminders(
		settings(true, false),
		state({ days: [day()], sessions: [session(new Date(2026, 11, 7, 7, 30))] }),
		new Date(2026, 11, 7, 8, 0),
	);
	assert.notEqual(planSignature(before), planSignature(after));
	assert.equal(after[0].day, "2026-12-08");
});

test("settings read back from the device fall back to the defaults", () => {
	assert.deepEqual(parseReminderSettings(null), DEFAULT_REMINDER_SETTINGS);
	assert.deepEqual(parseReminderSettings("x"), DEFAULT_REMINDER_SETTINGS);
	assert.deepEqual(
		parseReminderSettings({
			sessions: { enabled: true, hour: 7, minute: 45 },
			journal: { enabled: "yes", hour: 25, minute: 1.5 },
		}),
		{
			sessions: { enabled: true, hour: 7, minute: 45 },
			journal: { enabled: false, hour: 20, minute: 30 },
		},
	);
});

test("an indicator with a condition is reminded only on the days it is asked", () => {
	const indicators = [
		{ id: "indicator-a", cadence: "daily" as const },
		{
			id: "indicator-b",
			cadence: "daily" as const,
			ask_after_program_day_id: "day-a",
		},
	];
	const entries = [
		{
			indicator_id: "indicator-a",
			entry_date: "2026-12-07",
			value_number: 1,
			value_text: null,
		},
	];
	// No session today: only « indicator-a » is expected, and it is noted
	const without = planReminders(
		settings(false, true),
		state({ indicators, entries }),
		MONDAY_7AM(),
	);
	assert.equal(without[0].day, "2026-12-08");
	// A session of its day done today: it is expected, and missing
	const withSession = planReminders(
		settings(false, true),
		state({
			indicators,
			entries,
			sessions: [session(new Date(2026, 11, 7, 6, 0))],
		}),
		MONDAY_7AM(),
	);
	assert.equal(withSession[0].day, "2026-12-07");
});

test("an indicator with a period is reminded only inside it", () => {
	const indicators = [
		{
			id: "indicator-a",
			cadence: "daily" as const,
			ask_from: "2026-12-09",
			ask_until: "2026-12-10",
		},
	];
	const plan = planReminders(
		settings(false, true),
		state({ indicators }),
		MONDAY_7AM(),
	);
	assert.deepEqual(
		plan.map((reminder) => reminder.day),
		["2026-12-09", "2026-12-10"],
	);
});

test("the settings in one line", () => {
	const settings = DEFAULT_REMINDER_SETTINGS;
	assert.equal(remindersText(settings), "Aucun");
	assert.equal(
		remindersText({
			sessions: { ...settings.sessions, enabled: true },
			journal: { ...settings.journal, enabled: true },
		}),
		"Séances à 09:00 · journal à 20:30",
	);
});
