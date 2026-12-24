import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import type { Cues } from "@/lib/program/cues";
import type { Tolerance } from "@/lib/session/tolerance";

import { queryClient, queryKeys, unwrap, unwrapMaybe } from "./client";
import { useProfile } from "./profile";
import {
	ruleForSaveSlot,
	writeProgressionRule,
	writeTolerance,
} from "./slot-rule";
import type {
	DayCadence,
	ExecutionMode,
	FinisherKind,
	LoadRule,
	LoadType,
	Program,
	ProgramDay,
	ProgramListItem,
	ProgressionRule,
} from "./types";

// slots has two foreign keys to movements (movement, finisher): each embed names its own
const PROGRAM_SELECT =
	"*, program_days(*, slots(*, movement:movements!slots_movement_id_fkey(*), finisher_movement:movements!slots_finisher_movement_id_fkey(*), alternatives:slot_alternatives(position, reason, label, set_count, rep_min, rep_max, hold_seconds, load_kg, movement:movements(*)), set_prescriptions(*)))";

const byPosition = (a: { position: number }, b: { position: number }) =>
	a.position - b.position;

function sortProgram(program: Program): Program {
	return {
		...program,
		program_days: [...program.program_days].sort(byPosition).map((day) => ({
			...day,
			slots: [...day.slots].sort(byPosition).map((slot) => ({
				...slot,
				alternatives: [...slot.alternatives].sort(byPosition),
				set_prescriptions: [...slot.set_prescriptions].sort(byPosition),
			})),
		})),
	};
}

// One of the user's programs, its days in order, each day's slots with their movement, alternatives
// and set prescriptions. A session reads its own program this way, whichever one is active.
const programQuery = (programId: string | null) =>
	queryOptions({
		queryKey: queryKeys.program(programId ?? "none"),
		// Programs only change through the mutations below, which invalidate them: no background
		// refetch that could reset a draft being edited
		staleTime: Infinity,
		queryFn: async (): Promise<Program | null> => {
			const program = unwrapMaybe<Program>(
				await supabase
					.from("programs")
					.select(PROGRAM_SELECT)
					.eq("id", programId as string)
					.maybeSingle(),
			);
			return program ? sortProgram(program) : null;
		},
	});

export function useProgram(programId: string | null) {
	const query = useQuery({
		...programQuery(programId),
		enabled: Boolean(programId),
	});
	return { ...query, data: programId ? query.data : null };
}

/** Reads a program ahead, so that opening one of its days waits for nothing, even without a network */
export function prefetchProgram(programId: string) {
	return queryClient.prefetchQuery(programQuery(programId));
}

// The program the user trains with: the one whose next day is suggested first
export function useActiveProgram() {
	const profile = useProfile();
	const query = useProgram(profile.data?.active_program_id ?? null);
	return {
		...query,
		isLoading: profile.isLoading || query.isLoading,
		isError: profile.isError || query.isError,
	};
}

// Every program of the user with its days (no slots, only how many) and their cadence, to pick a program
// or one of its days and to know what is due today
export function usePrograms() {
	return useQuery({
		queryKey: [...queryKeys.programs, "list"],
		queryFn: async (): Promise<ProgramListItem[]> => {
			const programs = unwrap(
				await supabase
					.from("programs")
					.select(
						"id, name, created_at, archived_at, plan_id, program_days(id, name, position, cadence, cadence_count, min_gap_hours, execution_mode, slots(count))",
					)
					.order("created_at", { ascending: true }),
			);
			return programs.map((program) => ({
				...program,
				program_days: [...program.program_days].sort(byPosition),
			}));
		},
	});
}

/** A program day as the stage screen reads it: its exercises with what each one asks */
export type DayDetail = {
	id: string;
	name: string;
	execution_mode: ExecutionMode;
	slots: {
		id: string;
		position: number;
		note: string | null;
		cues: unknown;
		effort_cap: number | null;
		rest_seconds: number | null;
		movement: {
			id: string;
			name: string;
			owner_id: string | null;
			measure: "reps" | "duration";
			unilateral: boolean;
			increment_kg: number | null;
			load_type: LoadType;
		};
		set_prescriptions: {
			position: number;
			rep_min: number | null;
			rep_max: number | null;
			hold_seconds: number | null;
			distance_m: number | null;
			label: string | null;
		}[];
	}[];
};

// Some program days with their exercises in order, whatever program they belong to (the days of a stage)
export function useProgramDays(dayIds: string[]) {
	const ids = [...dayIds].sort();
	return useQuery({
		queryKey: [...queryKeys.programs, "days", ids.join()],
		enabled: ids.length > 0,
		queryFn: async (): Promise<DayDetail[]> => {
			const days = unwrap(
				await supabase
					.from("program_days")
					.select(
						"id, name, execution_mode, slots(id, position, note, cues, effort_cap, rest_seconds, movement:movements!slots_movement_id_fkey(id, name, owner_id, measure, unilateral, increment_kg, load_type), set_prescriptions(position, rep_min, rep_max, hold_seconds, distance_m, label))",
					)
					.in("id", ids),
			) as unknown as DayDetail[];
			return days.map((day) => ({
				...day,
				slots: [...day.slots].sort(byPosition).map((slot) => ({
					...slot,
					set_prescriptions: [...slot.set_prescriptions].sort(byPosition),
				})),
			}));
		},
	});
}

// A new program with its first day; the active program does not change
export function useCreateProgram() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: { name: string; dayName: string }) =>
			unwrap(
				await supabase.rpc("create_program", {
					p_name: input.name,
					p_day_name: input.dayName,
				}),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

export function useRenameProgram() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: { id: string; name: string }) =>
			unwrap(
				await supabase
					.from("programs")
					.update({ name: input.name })
					.eq("id", input.id),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

// The program whose next day is suggested first when starting a session
export function useSetActiveProgram() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: { profileId: string; programId: string }) =>
			unwrap(
				await supabase
					.from("profiles")
					.update({ active_program_id: input.programId })
					.eq("id", input.profileId),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.profile }),
	});
}

// Archives a program: its days are no longer offered nor expected, its sessions and history stay. When it
// was the active one, the database moves the active program to the oldest program not archived.
export function useArchiveProgram() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(
				await supabase
					.from("programs")
					.update({ archived_at: new Date().toISOString() })
					.eq("id", id),
			),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.profile });
			queryClient.invalidateQueries({ queryKey: queryKeys.programs });
		},
	});
}

// Brings an archived program back: its days are offered and expected again
export function useUnarchiveProgram() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(
				await supabase
					.from("programs")
					.update({ archived_at: null })
					.eq("id", id),
			),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.profile });
			queryClient.invalidateQueries({ queryKey: queryKeys.programs });
		},
	});
}

// Deletes a program with its days and slots. Its sessions keep their label; their link to the day is
// cleared. When it was the active one, `nextActiveId` becomes active first, so the profile never
// points at nothing.
export function useDeleteProgram() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: {
			id: string;
			profileId: string;
			nextActiveId: string | null;
		}) => {
			if (input.nextActiveId) {
				unwrap(
					await supabase
						.from("profiles")
						.update({ active_program_id: input.nextActiveId })
						.eq("id", input.profileId),
				);
			}
			unwrap(await supabase.from("programs").delete().eq("id", input.id));
		},
		// Also after a failure: the active program may have changed before the delete failed
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.profile });
			queryClient.invalidateQueries({ queryKey: queryKeys.programs });
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
		},
	});
}

export type SlotDraft = {
	id?: string;
	movementId: string;
	alternativeIds: string[];
};

// Saves a day's slots in order: existing slots keep their prescriptions, new ones get 3 sets of 8-12,
// or of 30-45 seconds for a timed movement
export function useSaveProgramDay() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: { dayId: string; slots: SlotDraft[] }) =>
			unwrap(
				await supabase.rpc("save_program_day", {
					p_day_id: input.dayId,
					p_slots: input.slots.map((slot) => ({
						...(slot.id ? { id: slot.id } : {}),
						movement_id: slot.movementId,
						alternative_ids: slot.alternativeIds,
					})),
				}),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

export type SlotSettings = {
	progressionRule: ProgressionRule;
	/** The duration rule: seconds added once every set held its target */
	progressionStep: number | null;
	restSeconds: number | null;
	restPerSide: boolean;
	tempo: string;
	note: string;
	/** The « Consignes », null when empty (lib/program/cues.ts) */
	cues: Cues | null;
	/** The effort cap the user wrote, 0-10, only displayed */
	effortCap: number | null;
	/** The effort tolerance (lib/session/tolerance.ts); left out, the slot keeps its own */
	tolerance?: Tolerance | null;
	/** Another slot of the same day to do as a superset with, or null */
	supersetWith: string | null;
	isKeyLift: boolean;
	finisher: {
		kind: FinisherKind;
		count: number | null;
		/** Drop sets: kg removed per drop */
		loadStep: number | null;
		restSeconds: number | null;
		/** Switch: the easier movement */
		movementId: string | null;
	} | null;
};

export type SetPrescriptionDraft = {
	repMin: number | null;
	repMax: number | null;
	loadRule: LoadRule;
	loadValue: number | null;
	restSeconds: number | null;
	label: string | null;
	/** Hold of each rep, in seconds */
	holdSeconds: number | null;
	distanceM: number | null;
};

// save_slot writes the slot's settings and replaces its set prescriptions in one transaction; a rule it
// does not know, and the duration rule's step, are written on the slot just after (lib/queries/slot-rule.ts)
export function useSaveSlot() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: {
			slotId: string;
			settings: SlotSettings;
			sets: SetPrescriptionDraft[];
		}) => {
			unwrap(
				await supabase.rpc("save_slot", {
					p_slot_id: input.slotId,
					p_slot: {
						...ruleForSaveSlot(input.settings.progressionRule),
						rest_seconds: input.settings.restSeconds,
						rest_per_side: input.settings.restPerSide,
						tempo: input.settings.tempo,
						note: input.settings.note,
						cues: input.settings.cues,
						effort_cap: input.settings.effortCap,
						superset_with: input.settings.supersetWith,
						is_key_lift: input.settings.isKeyLift,
						finisher_kind: input.settings.finisher?.kind ?? null,
						finisher_count: input.settings.finisher?.count ?? null,
						finisher_load_step: input.settings.finisher?.loadStep ?? null,
						finisher_rest_seconds: input.settings.finisher?.restSeconds ?? null,
						finisher_movement_id: input.settings.finisher?.movementId ?? null,
					},
					p_sets: input.sets.map((set) => ({
						rep_min: set.repMin,
						rep_max: set.repMax,
						load_rule: set.loadRule,
						load_value: set.loadValue,
						rest_seconds: set.restSeconds,
						label: set.label,
						hold_seconds: set.holdSeconds,
						distance_m: set.distanceM,
					})),
				}),
			);
			// Always written: a rule save_slot knows clears a step left by the duration rule
			await writeProgressionRule(
				supabase,
				input.slotId,
				input.settings.progressionRule,
				input.settings.progressionStep,
			);
			if (input.settings.tolerance !== undefined) {
				await writeTolerance(supabase, input.slotId, input.settings.tolerance);
			}
		},
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

export function useCreateProgramDay() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: {
			programId: string;
			name: string;
			position: number;
		}): Promise<Omit<ProgramDay, "slots">> =>
			unwrap(
				await supabase
					.from("program_days")
					.insert({
						program_id: input.programId,
						name: input.name,
						position: input.position,
					})
					.select()
					.single(),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

export function useRenameProgramDay() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: { id: string; name: string }) =>
			unwrap(
				await supabase
					.from("program_days")
					.update({ name: input.name })
					.eq("id", input.id),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

// How often a day is meant to be done (free, n times a day or a week) and the minimum delay between two
// of its sessions. A plain update: the database checks the shape (program_days_cadence_shape).
export function useSetDayCadence() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: {
			id: string;
			cadence: DayCadence;
			count: number | null;
			minGapHours: number | null;
		}) =>
			unwrap(
				await supabase
					.from("program_days")
					.update({
						cadence: input.cadence,
						cadence_count: input.cadence === "free" ? null : input.count,
						min_gap_hours: input.minGapHours,
					})
					.eq("id", input.id),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

// How a day's session runs: the guided session, or the « Routine express » (a checklist)
export function useSetDayExecutionMode() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (input: { id: string; mode: ExecutionMode }) =>
			unwrap(
				await supabase
					.from("program_days")
					.update({ execution_mode: input.mode })
					.eq("id", input.id),
			),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.programs });
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
		},
	});
}

/** Saves the days' order: positions 1..n in the order given */
export function useReorderProgramDays() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (dayIds: string[]) => {
			const results = await Promise.all(
				dayIds.map((id, index) =>
					supabase
						.from("program_days")
						.update({ position: index + 1 })
						.eq("id", id),
				),
			);
			for (const result of results) unwrap(result);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: queryKeys.programs }),
	});
}

// Sessions of the day keep their label; their link to the day is cleared
export function useDeleteProgramDay() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("program_days").delete().eq("id", id)),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.programs });
			queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
		},
	});
}
