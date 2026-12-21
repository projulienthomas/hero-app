import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

import { keptSkips } from "./questions";

// Ids and days only: nothing of what the user notes
const STORAGE_KEY = "journal-skipped:v1";

const keyOf = (id: string, day: string) => `${id}|${day}`;

/**
 * The questions left without an answer on purpose, kept on the device so a day that was finished
 * stays finished when the app opens again. Without the storage, they are only forgotten sooner.
 */
export function useSkippedQuestions(today: string) {
	const [skipped, setSkipped] = useState<string[] | null>(null);

	const update = (next: string[]) => {
		setSkipped(next);
		AsyncStorage.setItem(
			STORAGE_KEY,
			JSON.stringify(keptSkips(next, today)),
		).catch(() => {});
	};

	useEffect(() => {
		AsyncStorage.getItem(STORAGE_KEY)
			.then((stored) =>
				setSkipped(keptSkips(JSON.parse(stored ?? "[]"), today)),
			)
			.catch(() => setSkipped([]));
	}, []);

	return {
		isLoading: skipped === null,
		has: (id: string, day: string) =>
			skipped?.includes(keyOf(id, day)) ?? false,
		add: (id: string, day: string) =>
			update([...(skipped ?? []), keyOf(id, day)]),
		/** The questions of a day are asked again */
		remove: (ids: string[], day: string) =>
			update(
				(skipped ?? []).filter(
					(key) => !ids.some((id) => key === keyOf(id, day)),
				),
			),
	};
}
