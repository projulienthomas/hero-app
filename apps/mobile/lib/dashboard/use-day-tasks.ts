import { useRouter } from "expo-router";

import type { TaskContext } from "@/components/home-now";
import { estimatedMinutes } from "@/lib/dashboard/duration";
import type { useHomeData } from "@/lib/dashboard/use-home-data";
import {
	shortDays,
	type HomeTask,
	type JournalMoment,
} from "@/lib/pathway/home";
import { useProgramDays } from "@/lib/queries/programs";
import { useStartSession } from "@/lib/session/use-start-session";

/** The journal, on the questions of one moment when it is divided */
export const journalHref = (moment: JournalMoment) => ({
	pathname: "/journal" as const,
	params: moment === "day" ? {} : { moment },
});

/** What the tasks of the day are written with, and what a tap on one opens */
export function useDayTasks(home: ReturnType<typeof useHomeData>, now: Date) {
	const router = useRouter();
	const startSession = useStartSession();
	// Every day that can be listed, so that the durations are read once and not again after each session
	const listedDays = useProgramDays(home.doableDays.map((day) => day.id));
	const programDays = home.programs.flatMap((program) => program.program_days);
	const done = home.facts.filter((session) => session.done);
	const isQuick = (dayId: string) =>
		programDays.find((day) => day.id === dayId)?.execution_mode === "quick";

	const context: Omit<TaskContext, "shared"> = {
		now,
		minutesOf: (dayId) =>
			estimatedMinutes(
				listedDays.data?.find((day) => day.id === dayId)?.slots ?? [],
			),
	};

	const open = (task: HomeTask) => {
		if (task.kind === "journal") {
			router.push(journalHref(task.journal.moment));
		} else if (task.kind === "day") {
			startSession.start({ id: task.item.dayId, name: task.item.name });
		} else if (task.kind === "next") {
			startSession.start({ id: task.day.id, name: task.day.name });
		} else if (task.dayId === null) {
			router.push(`/session/${task.sessionId}`);
		} else {
			// Straight back to where the session is done, not to its summary
			router.push({
				pathname: isQuick(task.dayId)
					? "/(protected)/quick-session"
					: "/(protected)/guided-session",
				params: { sessionId: task.sessionId },
			});
		}
	};

	return {
		exercisesOf: (dayId: string) =>
			listedDays.data
				?.find((day) => day.id === dayId)
				?.slots.map((slot) => slot.movement.name) ?? [],
		context,
		open,
		isPending: startSession.isPending,
		short: shortDays({
			days: home.doableDays,
			items: home.items,
			doneToday: new Set(
				done
					.filter((session) => session.day === home.today)
					.flatMap((session) => session.programDayId ?? []),
			),
			minutesOf: context.minutesOf,
		}),
	};
}
