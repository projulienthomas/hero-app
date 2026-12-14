import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";
import { goalsByHorizon, type GoalContext } from "@/lib/goals/evaluate";
import type { GoalHorizon, GoalTargetKind } from "@/lib/goals/target";
import { activeDays, criteriaDays, sessionFacts } from "@/lib/pathway/model";
import type { DayKey } from "@/lib/pathway/model";
import { resolvePlan } from "@/lib/plan/resolve";
import type { Json } from "@/types/database";

import { queryKeys, unwrap } from "./client";
import { useIndicators } from "./journal";
import { usePathwayData, usePathways } from "./pathways";
import { useProfile } from "./profile";
import { usePrograms } from "./programs";
import type { GoalRow, PlanRow } from "./types";

// Plans and their goals (ADR-0010). A plan gathers programs, pathways, indicators and goals; the
// active one is profiles.active_plan_id. The screens read it assembled by usePlanView.

// Every plan of the user in their order, archived ones included
export function usePlans() {
	return useQuery({
		queryKey: queryKeys.plans,
		queryFn: async (): Promise<PlanRow[]> =>
			unwrap(
				await supabase
					.from("plans")
					.select("*")
					.order("position", { ascending: true })
					.order("created_at", { ascending: true }),
			),
	});
}

// Every goal of the user, of every plan, in their order
export function useGoals() {
	return useQuery({
		queryKey: queryKeys.goals,
		queryFn: async (): Promise<GoalRow[]> =>
			unwrap(
				await supabase
					.from("goals")
					.select("*")
					.order("position", { ascending: true })
					.order("created_at", { ascending: true }),
			),
	});
}

// The active plan with its programs, main pathway and tracks, indicators and goals. A user without
// any plan gets one made up on the spot (id null), holding everything they have.
export function usePlanView() {
	const profile = useProfile();
	const plans = usePlans();
	const goals = useGoals();
	const programs = usePrograms();
	const pathways = usePathways();
	const indicators = useIndicators();
	const queries = [profile, plans, goals, programs, pathways, indicators];
	return {
		view: resolvePlan({
			plans: plans.data ?? [],
			activePlanId: profile.data?.active_plan_id,
			programs: programs.data ?? [],
			pathways: pathways.data ?? [],
			indicators: indicators.data ?? [],
			goals: goals.data ?? [],
		}),
		plans: plans.data ?? [],
		isLoading: queries.some((query) => query.isLoading),
		error: queries.find((query) => !query.data && query.error)?.error ?? null,
		refetch: () => queries.forEach((query) => query.refetch()),
	};
}

// The goals of the active plan in three groups, short, medium then long term, each evaluated today:
// the macro view. Shares its queries with the pathway screens and the home screen.
export function usePlanGoals(today: DayKey) {
	const plan = usePlanView();
	const data = usePathwayData(today);
	const programs = data.programs.data ?? [];
	const context: GoalContext = {
		today,
		indicators: data.indicators.data ?? [],
		entries: data.entries.data ?? [],
		sessions: sessionFacts(data.sessions.data ?? []),
		days: criteriaDays(programs),
		planDayIds: activeDays(plan.view.programs).map((day) => day.id),
		pathways: data.pathways.data ?? [],
	};
	return {
		...plan,
		horizons: goalsByHorizon(plan.view.goals, context),
		isLoading: plan.isLoading || data.isLoading,
		error: plan.error ?? data.error,
		refetch: () => {
			plan.refetch();
			data.refetch();
		},
	};
}

const invalidatePlans = (client: ReturnType<typeof useQueryClient>) =>
	Promise.all([
		client.invalidateQueries({ queryKey: queryKeys.plans }),
		client.invalidateQueries({ queryKey: queryKeys.profile }),
	]);

// A new plan, after the others. It becomes the active one when asked, or when no plan is active yet.
export function useCreatePlan() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			name: string;
			note: string | null;
			position: number;
			makeActive: boolean;
		}) => {
			const plan: PlanRow = unwrap(
				await supabase
					.from("plans")
					.insert({
						name: input.name,
						note: input.note,
						position: input.position,
					})
					.select()
					.single(),
			);
			if (input.makeActive) {
				unwrap(
					await supabase
						.from("profiles")
						.update({ active_plan_id: plan.id })
						.eq("id", plan.owner_id),
				);
			}
			return plan;
		},
		onSettled: () => invalidatePlans(client),
	});
}

// A plan's name, note, order, archive state or home screen layout. Archiving the active plan makes
// the next one active (a trigger).
export function useUpdatePlan() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			id: string;
			changes: {
				name?: string;
				note?: string | null;
				position?: number;
				archived_at?: string | null;
				dashboard_config?: Json;
			};
		}) =>
			unwrap(
				await supabase.from("plans").update(input.changes).eq("id", input.id),
			),
		onSettled: () => invalidatePlans(client),
	});
}

// Deletes a plan and its goals; its programs, pathways and indicators stay, in no plan
export function useDeletePlan() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("plans").delete().eq("id", id)),
		onSettled: () =>
			Promise.all([
				invalidatePlans(client),
				client.invalidateQueries({ queryKey: queryKeys.goals }),
				client.invalidateQueries({ queryKey: queryKeys.programs }),
				client.invalidateQueries({ queryKey: queryKeys.pathways }),
				client.invalidateQueries({ queryKey: queryKeys.indicators }),
			]),
	});
}

// The plan the app shows
export function useSetActivePlan() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (input: { userId: string; planId: string }) =>
			unwrap(
				await supabase
					.from("profiles")
					.update({ active_plan_id: input.planId })
					.eq("id", input.userId),
			),
		onSettled: () =>
			client.invalidateQueries({ queryKey: queryKeys.profile }),
	});
}

const PLAN_ITEM_KEYS = {
	programs: queryKeys.programs,
	pathways: queryKeys.pathways,
	indicators: queryKeys.indicators,
} as const;

// Puts a program, a pathway or an indicator in a plan, or in none (null: shown with every plan)
export function useSetPlanOf() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			table: keyof typeof PLAN_ITEM_KEYS;
			id: string;
			planId: string | null;
		}) =>
			unwrap(
				await supabase
					.from(input.table)
					.update({ plan_id: input.planId })
					.eq("id", input.id),
			),
		onSettled: (_data, _error, input) =>
			client.invalidateQueries({ queryKey: PLAN_ITEM_KEYS[input.table] }),
	});
}

export type GoalInput = {
	id: string;
	plan_id: string;
	horizon: GoalHorizon;
	title: string;
	note: string | null;
	target_date: DayKey | null;
	target_kind: GoalTargetKind;
	target_config: Json;
	position: number;
};

// Creates or updates a goal; the id comes from the app, so saving twice writes the same goal
export function useSaveGoal() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (input: GoalInput) =>
			unwrap(await supabase.from("goals").upsert(input)),
		onSettled: () => client.invalidateQueries({ queryKey: queryKeys.goals }),
	});
}

// The user says a goal is reached, or takes it back (null). The app never does it on its own.
export function useSetGoalAchieved() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (input: { id: string; achievedAt: string | null }) =>
			unwrap(
				await supabase
					.from("goals")
					.update({ achieved_at: input.achievedAt })
					.eq("id", input.id),
			),
		onSettled: () => client.invalidateQueries({ queryKey: queryKeys.goals }),
	});
}

export function useDeleteGoal() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: async (id: string) =>
			unwrap(await supabase.from("goals").delete().eq("id", id)),
		onSettled: () => client.invalidateQueries({ queryKey: queryKeys.goals }),
	});
}
