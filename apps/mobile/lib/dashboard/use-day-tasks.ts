import { useRouter } from "expo-router";

import type { TaskContext } from "@/components/home-now";
import { estimatedMinutes } from "@/lib/dashboard/duration";
import type { useHomeData } from "@/lib/dashboard/use-home-data";
import { shortDays, type HomeTask } from "@/lib/pathway/home";
import { useProgramDays } from "@/lib/queries/programs";
import { useStartSession } from "@/lib/session/use-start-session";

/** What the tasks of the day are written with, and what a tap on one opens */
export function useDayTasks(home: ReturnType<typeof useHomeData>, now: Date) {
	const router = useRouter();
	const startSession = useStartSession();
	// Every day that can be listed, so that the durations are read once and not again after each session
	const listedDays = useProgramDays(home.doableDays.map((day) => day.id));
	const programDays = home.programs.flatMap((program) => program.program_days);
	const done = home.facts.filter((session) => session.done);
	const known = new Set(done.map((session) => session.programDayId));
	const isQuick = (dayId: string) =>
		programDays.find((day) => day.id === dayId)?.execution_mode === "quick";

	const context: Omit<TaskContext, "shared"> = {
		now,
		minutesOf: (dayId) =>
			estimatedMinutes(
				listedDays.data?.find((day) => day.id === dayId)?.slots ?? [],
			),
		// The first time, the user reads what to do; then one tap says it is done
		isKnown: (dayId) => isQuick(dayId) && known.has(dayId),
	};

	const open = (task: HomeTask) => {
		if (task.kind === "journal") {
			const moment = task.journal.moment;
			router.push({
				pathname: "/journal",
				params: moment === "day" ? {} : { moment },
			});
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
