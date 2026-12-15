// Generated from Supabase (Hero-App project). Do not edit by hand.
// Regenerate after every migration in supabase/migrations.

export type Json =
	| string
	| number
	| boolean
	| null
	| { [key: string]: Json | undefined }
	| Json[];

export type Database = {
	public: {
		Tables: {
			default_exercise_types: {
				Row: {
					key: string;
					name: string;
					sort_order: number;
					trophy_locked: boolean;
				};
				ComputedFields: never;
				Insert: {
					key: string;
					name: string;
					sort_order: number;
					trophy_locked?: boolean;
				};
				Update: {
					key?: string;
					name?: string;
					sort_order?: number;
					trophy_locked?: boolean;
				};
				Relationships: [];
			};
			feedbacks: {
				Row: {
					created_at: string;
					id: string;
					message: string | null;
					owner_id: string;
					subject: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					message?: string | null;
					owner_id: string;
					subject: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					message?: string | null;
					owner_id?: string;
					subject?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "feedbacks_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			goals: {
				Row: {
					achieved_at: string | null;
					created_at: string;
					horizon: Database["public"]["Enums"]["goal_horizon"];
					id: string;
					note: string | null;
					owner_id: string;
					plan_id: string;
					position: number;
					target_config: Json;
					target_date: string | null;
					target_kind: Database["public"]["Enums"]["goal_target_kind"];
					title: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					achieved_at?: string | null;
					created_at?: string;
					horizon: Database["public"]["Enums"]["goal_horizon"];
					id?: string;
					note?: string | null;
					owner_id?: string;
					plan_id: string;
					position?: number;
					target_config?: Json;
					target_date?: string | null;
					target_kind?: Database["public"]["Enums"]["goal_target_kind"];
					title: string;
					updated_at?: string;
				};
				Update: {
					achieved_at?: string | null;
					created_at?: string;
					horizon?: Database["public"]["Enums"]["goal_horizon"];
					id?: string;
					note?: string | null;
					owner_id?: string;
					plan_id?: string;
					position?: number;
					target_config?: Json;
					target_date?: string | null;
					target_kind?: Database["public"]["Enums"]["goal_target_kind"];
					title?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "goals_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "goals_plan_id_fkey";
						columns: ["plan_id"];
						isOneToOne: false;
						referencedRelation: "plans";
						referencedColumns: ["id"];
					},
				];
			};
			indicator_entries: {
				Row: {
					created_at: string;
					entry_date: string;
					id: string;
					indicator_id: string;
					owner_id: string;
					updated_at: string;
					value_choices: string[] | null;
					value_number: number | null;
					value_text: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					entry_date: string;
					id?: string;
					indicator_id: string;
					owner_id?: string;
					updated_at?: string;
					value_choices?: string[] | null;
					value_number?: number | null;
					value_text?: string | null;
				};
				Update: {
					created_at?: string;
					entry_date?: string;
					id?: string;
					indicator_id?: string;
					owner_id?: string;
					updated_at?: string;
					value_choices?: string[] | null;
					value_number?: number | null;
					value_text?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "indicator_entries_indicator_id_fkey";
						columns: ["indicator_id"];
						isOneToOne: false;
						referencedRelation: "indicators";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "indicator_entries_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			indicators: {
				Row: {
					archived_at: string | null;
					ask_after_program_day_id: string | null;
					ask_from: string | null;
					ask_if_indicator_id: string | null;
					ask_on_session_day: boolean;
					ask_until: string | null;
					cadence: Database["public"]["Enums"]["indicator_cadence"];
					choices: string[];
					created_at: string;
					group_name: string | null;
					help: string | null;
					id: string;
					interval_days: number | null;
					kind: Database["public"]["Enums"]["indicator_kind"];
					lower_is_better: boolean | null;
					max_value: number | null;
					min_value: number | null;
					multiple: boolean;
					name: string;
					owner_id: string;
					pinned: boolean;
					plan_id: string | null;
					position: number;
					unit: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					archived_at?: string | null;
					ask_after_program_day_id?: string | null;
					ask_from?: string | null;
					ask_if_indicator_id?: string | null;
					ask_on_session_day?: boolean;
					ask_until?: string | null;
					cadence?: Database["public"]["Enums"]["indicator_cadence"];
					choices?: string[];
					created_at?: string;
					group_name?: string | null;
					help?: string | null;
					id?: string;
					interval_days?: number | null;
					kind: Database["public"]["Enums"]["indicator_kind"];
					lower_is_better?: boolean | null;
					max_value?: number | null;
					min_value?: number | null;
					multiple?: boolean;
					name: string;
					owner_id?: string;
					pinned?: boolean;
					plan_id?: string | null;
					position?: number;
					unit?: string | null;
					updated_at?: string;
				};
				Update: {
					archived_at?: string | null;
					ask_after_program_day_id?: string | null;
					ask_from?: string | null;
					ask_if_indicator_id?: string | null;
					ask_on_session_day?: boolean;
					ask_until?: string | null;
					cadence?: Database["public"]["Enums"]["indicator_cadence"];
					choices?: string[];
					created_at?: string;
					group_name?: string | null;
					help?: string | null;
					id?: string;
					interval_days?: number | null;
					kind?: Database["public"]["Enums"]["indicator_kind"];
					lower_is_better?: boolean | null;
					max_value?: number | null;
					min_value?: number | null;
					multiple?: boolean;
					name?: string;
					owner_id?: string;
					pinned?: boolean;
					plan_id?: string | null;
					position?: number;
					unit?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "indicators_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "indicators_plan_id_fkey";
						columns: ["plan_id"];
						isOneToOne: false;
						referencedRelation: "plans";
						referencedColumns: ["id"];
					},
				];
			};
			logged_exercises: {
				Row: {
					comment: string | null;
					created_at: string;
					effort: number | null;
					feel: Json | null;
					id: string;
					movement_id: string;
					owner_id: string;
					session_id: string | null;
					slot_id: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					comment?: string | null;
					created_at?: string;
					effort?: number | null;
					feel?: Json | null;
					id?: string;
					movement_id: string;
					owner_id: string;
					session_id?: string | null;
					slot_id?: string | null;
					updated_at?: string;
				};
				Update: {
					comment?: string | null;
					created_at?: string;
					effort?: number | null;
					feel?: Json | null;
					id?: string;
					movement_id?: string;
					owner_id?: string;
					session_id?: string | null;
					slot_id?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "logged_exercises_movement_id_fkey";
						columns: ["movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "logged_exercises_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "logged_exercises_session_id_fkey";
						columns: ["session_id"];
						isOneToOne: false;
						referencedRelation: "sessions";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "logged_exercises_slot_id_fkey";
						columns: ["slot_id"];
						isOneToOne: false;
						referencedRelation: "slots";
						referencedColumns: ["id"];
					},
				];
			};
			logged_sets: {
				Row: {
					completed_at: string | null;
					created_at: string;
					distance_m: number | null;
					duration_seconds: number | null;
					effort: number | null;
					hold_seconds: number | null;
					id: string;
					kind: Database["public"]["Enums"]["set_kind"];
					logged_exercise_id: string;
					reps: number;
					set_order: number;
					side: Database["public"]["Enums"]["body_side"] | null;
					target_reason: string | null;
					target_rep_max: number | null;
					target_rep_min: number | null;
					target_weight: number | null;
					updated_at: string;
					weight: number;
				};
				ComputedFields: never;
				Insert: {
					completed_at?: string | null;
					created_at?: string;
					distance_m?: number | null;
					duration_seconds?: number | null;
					effort?: number | null;
					hold_seconds?: number | null;
					id?: string;
					kind?: Database["public"]["Enums"]["set_kind"];
					logged_exercise_id: string;
					reps: number;
					set_order: number;
					side?: Database["public"]["Enums"]["body_side"] | null;
					target_reason?: string | null;
					target_rep_max?: number | null;
					target_rep_min?: number | null;
					target_weight?: number | null;
					updated_at?: string;
					weight: number;
				};
				Update: {
					completed_at?: string | null;
					created_at?: string;
					distance_m?: number | null;
					duration_seconds?: number | null;
					effort?: number | null;
					hold_seconds?: number | null;
					id?: string;
					kind?: Database["public"]["Enums"]["set_kind"];
					logged_exercise_id?: string;
					reps?: number;
					set_order?: number;
					side?: Database["public"]["Enums"]["body_side"] | null;
					target_reason?: string | null;
					target_rep_max?: number | null;
					target_rep_min?: number | null;
					target_weight?: number | null;
					updated_at?: string;
					weight?: number;
				};
				Relationships: [
					{
						foreignKeyName: "logged_sets_logged_exercise_id_fkey";
						columns: ["logged_exercise_id"];
						isOneToOne: false;
						referencedRelation: "logged_exercises";
						referencedColumns: ["id"];
					},
				];
			};
			movement_image_sources: {
				Row: {
					attribution_required: boolean;
					id: string;
					license: string;
					license_url: string | null;
					name: string;
					note: string | null;
					url: string;
				};
				ComputedFields: never;
				Insert: {
					attribution_required?: boolean;
					id: string;
					license: string;
					license_url?: string | null;
					name: string;
					note?: string | null;
					url: string;
				};
				Update: {
					attribution_required?: boolean;
					id?: string;
					license?: string;
					license_url?: string | null;
					name?: string;
					note?: string | null;
					url?: string;
				};
				Relationships: [];
			};
			movement_settings: {
				Row: {
					increment_kg: number | null;
					load_type: Database["public"]["Enums"]["load_type"] | null;
					movement_id: string;
					unilateral: boolean | null;
					updated_at: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					increment_kg?: number | null;
					load_type?: Database["public"]["Enums"]["load_type"] | null;
					movement_id: string;
					unilateral?: boolean | null;
					updated_at?: string;
					user_id?: string;
				};
				Update: {
					increment_kg?: number | null;
					load_type?: Database["public"]["Enums"]["load_type"] | null;
					movement_id?: string;
					unilateral?: boolean | null;
					updated_at?: string;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "movement_settings_movement_id_fkey";
						columns: ["movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "movement_settings_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			movements: {
				Row: {
					aliases: string[];
					category: string | null;
					created_at: string;
					definition_key: string | null;
					equipment: string | null;
					id: string;
					image_author: string | null;
					image_paths: string[];
					image_source: string | null;
					image_source_url: string | null;
					increment_kg: number | null;
					instructions: string[];
					library_key: string | null;
					load_type: Database["public"]["Enums"]["load_type"];
					measure: Database["public"]["Enums"]["movement_measure"];
					name: string;
					notes: string | null;
					owner_id: string | null;
					primary_muscles: string[];
					secondary_muscles: string[];
					unilateral: boolean;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					aliases?: string[];
					category?: string | null;
					created_at?: string;
					definition_key?: string | null;
					equipment?: string | null;
					id?: string;
					image_author?: string | null;
					image_paths?: string[];
					image_source?: string | null;
					image_source_url?: string | null;
					increment_kg?: number | null;
					instructions?: string[];
					library_key?: string | null;
					load_type?: Database["public"]["Enums"]["load_type"];
					measure?: Database["public"]["Enums"]["movement_measure"];
					name: string;
					notes?: string | null;
					owner_id?: string | null;
					primary_muscles?: string[];
					secondary_muscles?: string[];
					unilateral?: boolean;
					updated_at?: string;
				};
				Update: {
					aliases?: string[];
					category?: string | null;
					created_at?: string;
					definition_key?: string | null;
					equipment?: string | null;
					id?: string;
					image_author?: string | null;
					image_paths?: string[];
					image_source?: string | null;
					image_source_url?: string | null;
					increment_kg?: number | null;
					instructions?: string[];
					library_key?: string | null;
					load_type?: Database["public"]["Enums"]["load_type"];
					measure?: Database["public"]["Enums"]["movement_measure"];
					name?: string;
					notes?: string | null;
					owner_id?: string | null;
					primary_muscles?: string[];
					secondary_muscles?: string[];
					unilateral?: boolean;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "movements_definition_key_fkey";
						columns: ["definition_key"];
						isOneToOne: false;
						referencedRelation: "default_exercise_types";
						referencedColumns: ["key"];
					},
					{
						foreignKeyName: "movements_image_source_fkey";
						columns: ["image_source"];
						isOneToOne: false;
						referencedRelation: "movement_image_sources";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "movements_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			pathway_criteria: {
				Row: {
					aggregate: Database["public"]["Enums"]["criterion_aggregate"] | null;
					comparator:
						| Database["public"]["Enums"]["criterion_comparator"]
						| null;
					confirmed_on: string | null;
					count_max: number | null;
					count_min: number | null;
					created_at: string;
					end_comparator:
						| Database["public"]["Enums"]["criterion_comparator"]
						| null;
					end_count: number | null;
					end_threshold: number | null;
					episode_rule_ids: string[] | null;
					exclude_indicator_id: string | null;
					group_id: string | null;
					id: string;
					indicator_id: string | null;
					kind: Database["public"]["Enums"]["criterion_kind"];
					label: string | null;
					min_entries: number | null;
					movement_id: string | null;
					owner_id: string;
					pathway_id: string;
					perf_duration_seconds: number | null;
					perf_metric: Database["public"]["Enums"]["performance_metric"] | null;
					perf_reps: number | null;
					perf_sets: number | null;
					perf_weight: number | null;
					perf_within_tolerance: boolean;
					position: number;
					program_day_id: string | null;
					reference: Database["public"]["Enums"]["criterion_reference"];
					reference_cap_plus: number | null;
					reference_days: number | null;
					reference_mode: Database["public"]["Enums"]["criterion_reference_mode"];
					reference_offset_days: number | null;
					reference_stat:
						| Database["public"]["Enums"]["reference_statistic"]
						| null;
					role: Database["public"]["Enums"]["criterion_role"];
					session_measure:
						| Database["public"]["Enums"]["session_measure"]
						| null;
					stage_id: string | null;
					threshold: number | null;
					updated_at: string;
					watch_action: Database["public"]["Enums"]["watch_action"] | null;
					window_days: number | null;
				};
				ComputedFields: never;
				Insert: {
					aggregate?: Database["public"]["Enums"]["criterion_aggregate"] | null;
					comparator?:
						| Database["public"]["Enums"]["criterion_comparator"]
						| null;
					confirmed_on?: string | null;
					count_max?: number | null;
					count_min?: number | null;
					created_at?: string;
					end_comparator?:
						| Database["public"]["Enums"]["criterion_comparator"]
						| null;
					end_count?: number | null;
					end_threshold?: number | null;
					episode_rule_ids?: string[] | null;
					exclude_indicator_id?: string | null;
					group_id?: string | null;
					id?: string;
					indicator_id?: string | null;
					kind: Database["public"]["Enums"]["criterion_kind"];
					label?: string | null;
					min_entries?: number | null;
					movement_id?: string | null;
					owner_id?: string;
					pathway_id: string;
					perf_duration_seconds?: number | null;
					perf_metric?:
						| Database["public"]["Enums"]["performance_metric"]
						| null;
					perf_reps?: number | null;
					perf_sets?: number | null;
					perf_weight?: number | null;
					perf_within_tolerance?: boolean;
					position?: number;
					program_day_id?: string | null;
					reference?: Database["public"]["Enums"]["criterion_reference"];
					reference_cap_plus?: number | null;
					reference_days?: number | null;
					reference_mode?: Database["public"]["Enums"]["criterion_reference_mode"];
					reference_offset_days?: number | null;
					reference_stat?:
						| Database["public"]["Enums"]["reference_statistic"]
						| null;
					role: Database["public"]["Enums"]["criterion_role"];
					session_measure?:
						| Database["public"]["Enums"]["session_measure"]
						| null;
					stage_id?: string | null;
					threshold?: number | null;
					updated_at?: string;
					watch_action?: Database["public"]["Enums"]["watch_action"] | null;
					window_days?: number | null;
				};
				Update: {
					aggregate?: Database["public"]["Enums"]["criterion_aggregate"] | null;
					comparator?:
						| Database["public"]["Enums"]["criterion_comparator"]
						| null;
					confirmed_on?: string | null;
					count_max?: number | null;
					count_min?: number | null;
					created_at?: string;
					end_comparator?:
						| Database["public"]["Enums"]["criterion_comparator"]
						| null;
					end_count?: number | null;
					end_threshold?: number | null;
					episode_rule_ids?: string[] | null;
					exclude_indicator_id?: string | null;
					group_id?: string | null;
					id?: string;
					indicator_id?: string | null;
					kind?: Database["public"]["Enums"]["criterion_kind"];
					label?: string | null;
					min_entries?: number | null;
					movement_id?: string | null;
					owner_id?: string;
					pathway_id?: string;
					perf_duration_seconds?: number | null;
					perf_metric?:
						| Database["public"]["Enums"]["performance_metric"]
						| null;
					perf_reps?: number | null;
					perf_sets?: number | null;
					perf_weight?: number | null;
					perf_within_tolerance?: boolean;
					position?: number;
					program_day_id?: string | null;
					reference?: Database["public"]["Enums"]["criterion_reference"];
					reference_cap_plus?: number | null;
					reference_days?: number | null;
					reference_mode?: Database["public"]["Enums"]["criterion_reference_mode"];
					reference_offset_days?: number | null;
					reference_stat?:
						| Database["public"]["Enums"]["reference_statistic"]
						| null;
					role?: Database["public"]["Enums"]["criterion_role"];
					session_measure?:
						| Database["public"]["Enums"]["session_measure"]
						| null;
					stage_id?: string | null;
					threshold?: number | null;
					updated_at?: string;
					watch_action?: Database["public"]["Enums"]["watch_action"] | null;
					window_days?: number | null;
				};
				Relationships: [
					{
						foreignKeyName: "pathway_criteria_group_id_fkey";
						columns: ["group_id"];
						isOneToOne: false;
						referencedRelation: "pathway_criterion_groups";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criteria_indicator_id_fkey";
						columns: ["indicator_id"];
						isOneToOne: false;
						referencedRelation: "indicators";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criteria_movement_id_fkey";
						columns: ["movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criteria_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criteria_pathway_id_fkey";
						columns: ["pathway_id"];
						isOneToOne: false;
						referencedRelation: "pathways";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criteria_program_day_id_fkey";
						columns: ["program_day_id"];
						isOneToOne: false;
						referencedRelation: "program_days";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criteria_stage_id_fkey";
						columns: ["stage_id"];
						isOneToOne: false;
						referencedRelation: "pathway_stages";
						referencedColumns: ["id"];
					},
				];
			};
			pathway_criterion_groups: {
				Row: {
					created_at: string;
					id: string;
					label: string | null;
					min_met: number;
					owner_id: string;
					position: number;
					stage_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					label?: string | null;
					min_met: number;
					owner_id?: string;
					position?: number;
					stage_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					label?: string | null;
					min_met?: number;
					owner_id?: string;
					position?: number;
					stage_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "pathway_criterion_groups_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_criterion_groups_stage_id_fkey";
						columns: ["stage_id"];
						isOneToOne: false;
						referencedRelation: "pathway_stages";
						referencedColumns: ["id"];
					},
				];
			};
			pathway_reminders: {
				Row: {
					after_days: number;
					created_at: string;
					done_on: string | null;
					id: string;
					label: string;
					note: string | null;
					owner_id: string;
					pathway_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					after_days: number;
					created_at?: string;
					done_on?: string | null;
					id?: string;
					label: string;
					note?: string | null;
					owner_id?: string;
					pathway_id: string;
					updated_at?: string;
				};
				Update: {
					after_days?: number;
					created_at?: string;
					done_on?: string | null;
					id?: string;
					label?: string;
					note?: string | null;
					owner_id?: string;
					pathway_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "pathway_reminders_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_reminders_pathway_id_fkey";
						columns: ["pathway_id"];
						isOneToOne: false;
						referencedRelation: "pathways";
						referencedColumns: ["id"];
					},
				];
			};
			pathway_stage_days: {
				Row: {
					created_at: string;
					owner_id: string;
					program_day_id: string;
					stage_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					owner_id?: string;
					program_day_id: string;
					stage_id: string;
				};
				Update: {
					created_at?: string;
					owner_id?: string;
					program_day_id?: string;
					stage_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "pathway_stage_days_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_stage_days_program_day_id_fkey";
						columns: ["program_day_id"];
						isOneToOne: false;
						referencedRelation: "program_days";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_stage_days_stage_id_fkey";
						columns: ["stage_id"];
						isOneToOne: false;
						referencedRelation: "pathway_stages";
						referencedColumns: ["id"];
					},
				];
			};
			pathway_stages: {
				Row: {
					created_at: string;
					expected_days: number | null;
					id: string;
					name: string;
					note: string | null;
					owner_id: string;
					pathway_id: string;
					position: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					expected_days?: number | null;
					id?: string;
					name: string;
					note?: string | null;
					owner_id?: string;
					pathway_id: string;
					position: number;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					expected_days?: number | null;
					id?: string;
					name?: string;
					note?: string | null;
					owner_id?: string;
					pathway_id?: string;
					position?: number;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "pathway_stages_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_stages_pathway_id_fkey";
						columns: ["pathway_id"];
						isOneToOne: false;
						referencedRelation: "pathways";
						referencedColumns: ["id"];
					},
				];
			};
			pathway_transitions: {
				Row: {
					created_at: string;
					effective_on: string;
					from_stage_id: string | null;
					id: string;
					kind: Database["public"]["Enums"]["transition_kind"];
					note: string | null;
					owner_id: string;
					pathway_id: string;
					proposed: boolean;
					reason: string | null;
					to_stage_id: string | null;
					to_stage_name: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					effective_on: string;
					from_stage_id?: string | null;
					id?: string;
					kind: Database["public"]["Enums"]["transition_kind"];
					note?: string | null;
					owner_id?: string;
					pathway_id: string;
					proposed?: boolean;
					reason?: string | null;
					to_stage_id?: string | null;
					to_stage_name?: string | null;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					effective_on?: string;
					from_stage_id?: string | null;
					id?: string;
					kind?: Database["public"]["Enums"]["transition_kind"];
					note?: string | null;
					owner_id?: string;
					pathway_id?: string;
					proposed?: boolean;
					reason?: string | null;
					to_stage_id?: string | null;
					to_stage_name?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "pathway_transitions_from_stage_id_fkey";
						columns: ["from_stage_id"];
						isOneToOne: false;
						referencedRelation: "pathway_stages";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_transitions_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_transitions_pathway_id_fkey";
						columns: ["pathway_id"];
						isOneToOne: false;
						referencedRelation: "pathways";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathway_transitions_to_stage_id_fkey";
						columns: ["to_stage_id"];
						isOneToOne: false;
						referencedRelation: "pathway_stages";
						referencedColumns: ["id"];
					},
				];
			};
			pathways: {
				Row: {
					archived_at: string | null;
					baseline_from: string | null;
					baseline_to: string | null;
					created_at: string;
					id: string;
					name: string;
					note: string | null;
					owner_id: string;
					plan_id: string | null;
					position: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					archived_at?: string | null;
					baseline_from?: string | null;
					baseline_to?: string | null;
					created_at?: string;
					id?: string;
					name: string;
					note?: string | null;
					owner_id?: string;
					plan_id?: string | null;
					position?: number;
					updated_at?: string;
				};
				Update: {
					archived_at?: string | null;
					baseline_from?: string | null;
					baseline_to?: string | null;
					created_at?: string;
					id?: string;
					name?: string;
					note?: string | null;
					owner_id?: string;
					plan_id?: string | null;
					position?: number;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "pathways_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "pathways_plan_id_fkey";
						columns: ["plan_id"];
						isOneToOne: false;
						referencedRelation: "plans";
						referencedColumns: ["id"];
					},
				];
			};
			places: {
				Row: {
					band_levels: number | null;
					created_at: string;
					dumbbell_min_kg: number | null;
					dumbbell_step_kg: number | null;
					equipment: string[];
					id: string;
					name: string;
					owner_id: string;
					position: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					band_levels?: number | null;
					created_at?: string;
					dumbbell_min_kg?: number | null;
					dumbbell_step_kg?: number | null;
					equipment?: string[];
					id?: string;
					name: string;
					owner_id?: string;
					position?: number;
					updated_at?: string;
				};
				Update: {
					band_levels?: number | null;
					created_at?: string;
					dumbbell_min_kg?: number | null;
					dumbbell_step_kg?: number | null;
					equipment?: string[];
					id?: string;
					name?: string;
					owner_id?: string;
					position?: number;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "places_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			plans: {
				Row: {
					archived_at: string | null;
					created_at: string;
					dashboard_config: Json;
					id: string;
					name: string;
					note: string | null;
					owner_id: string;
					position: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					archived_at?: string | null;
					created_at?: string;
					dashboard_config?: Json;
					id?: string;
					name: string;
					note?: string | null;
					owner_id?: string;
					position?: number;
					updated_at?: string;
				};
				Update: {
					archived_at?: string | null;
					created_at?: string;
					dashboard_config?: Json;
					id?: string;
					name?: string;
					note?: string | null;
					owner_id?: string;
					position?: number;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "plans_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			profiles: {
				Row: {
					active_plan_id: string | null;
					active_program_id: string | null;
					created_at: string;
					email: string | null;
					first_name: string | null;
					has_seen_onboarding: boolean;
					id: string;
					last_name: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					active_plan_id?: string | null;
					active_program_id?: string | null;
					created_at?: string;
					email?: string | null;
					first_name?: string | null;
					has_seen_onboarding?: boolean;
					id: string;
					last_name?: string | null;
					updated_at?: string;
				};
				Update: {
					active_plan_id?: string | null;
					active_program_id?: string | null;
					created_at?: string;
					email?: string | null;
					first_name?: string | null;
					has_seen_onboarding?: boolean;
					id?: string;
					last_name?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "profiles_active_plan_id_fkey";
						columns: ["active_plan_id"];
						isOneToOne: false;
						referencedRelation: "plans";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "profiles_active_program_id_fkey";
						columns: ["active_program_id"];
						isOneToOne: false;
						referencedRelation: "programs";
						referencedColumns: ["id"];
					},
				];
			};
			program_days: {
				Row: {
					cadence: Database["public"]["Enums"]["day_cadence"];
					cadence_count: number | null;
					created_at: string;
					execution_mode: Database["public"]["Enums"]["execution_mode"];
					id: string;
					legacy_session_type:
						| Database["public"]["Enums"]["session_type"]
						| null;
					min_gap_hours: number | null;
					name: string;
					position: number;
					program_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					cadence?: Database["public"]["Enums"]["day_cadence"];
					cadence_count?: number | null;
					created_at?: string;
					execution_mode?: Database["public"]["Enums"]["execution_mode"];
					id?: string;
					legacy_session_type?:
						| Database["public"]["Enums"]["session_type"]
						| null;
					min_gap_hours?: number | null;
					name: string;
					position: number;
					program_id: string;
					updated_at?: string;
				};
				Update: {
					cadence?: Database["public"]["Enums"]["day_cadence"];
					cadence_count?: number | null;
					created_at?: string;
					execution_mode?: Database["public"]["Enums"]["execution_mode"];
					id?: string;
					legacy_session_type?:
						| Database["public"]["Enums"]["session_type"]
						| null;
					min_gap_hours?: number | null;
					name?: string;
					position?: number;
					program_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "program_days_program_id_fkey";
						columns: ["program_id"];
						isOneToOne: false;
						referencedRelation: "programs";
						referencedColumns: ["id"];
					},
				];
			};
			programs: {
				Row: {
					archived_at: string | null;
					created_at: string;
					id: string;
					legacy_key: string | null;
					name: string;
					owner_id: string;
					plan_id: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					archived_at?: string | null;
					created_at?: string;
					id?: string;
					legacy_key?: string | null;
					name: string;
					owner_id: string;
					plan_id?: string | null;
					updated_at?: string;
				};
				Update: {
					archived_at?: string | null;
					created_at?: string;
					id?: string;
					legacy_key?: string | null;
					name?: string;
					owner_id?: string;
					plan_id?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "programs_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "programs_plan_id_fkey";
						columns: ["plan_id"];
						isOneToOne: false;
						referencedRelation: "plans";
						referencedColumns: ["id"];
					},
				];
			};
			sessions: {
				Row: {
					body_weight: number;
					comment: string | null;
					created_at: string;
					date_session: string;
					ended_at: string | null;
					id: string;
					is_done: boolean;
					label: string | null;
					owner_id: string;
					place_id: string | null;
					program_day_id: string | null;
					started_at: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					body_weight: number;
					comment?: string | null;
					created_at?: string;
					date_session: string;
					ended_at?: string | null;
					id?: string;
					is_done?: boolean;
					label?: string | null;
					owner_id: string;
					place_id?: string | null;
					program_day_id?: string | null;
					started_at?: string | null;
					updated_at?: string;
				};
				Update: {
					body_weight?: number;
					comment?: string | null;
					created_at?: string;
					date_session?: string;
					ended_at?: string | null;
					id?: string;
					is_done?: boolean;
					label?: string | null;
					owner_id?: string;
					place_id?: string | null;
					program_day_id?: string | null;
					started_at?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "sessions_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "sessions_place_id_fkey";
						columns: ["place_id"];
						isOneToOne: false;
						referencedRelation: "places";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "sessions_program_day_id_fkey";
						columns: ["program_day_id"];
						isOneToOne: false;
						referencedRelation: "program_days";
						referencedColumns: ["id"];
					},
				];
			};
			set_prescriptions: {
				Row: {
					distance_m: number | null;
					hold_seconds: number | null;
					id: string;
					label: string | null;
					load_rule: Database["public"]["Enums"]["load_rule"];
					load_value: number | null;
					position: number;
					rep_max: number | null;
					rep_min: number | null;
					rest_seconds: number | null;
					slot_id: string;
				};
				ComputedFields: never;
				Insert: {
					distance_m?: number | null;
					hold_seconds?: number | null;
					id?: string;
					label?: string | null;
					load_rule?: Database["public"]["Enums"]["load_rule"];
					load_value?: number | null;
					position: number;
					rep_max?: number | null;
					rep_min?: number | null;
					rest_seconds?: number | null;
					slot_id: string;
				};
				Update: {
					distance_m?: number | null;
					hold_seconds?: number | null;
					id?: string;
					label?: string | null;
					load_rule?: Database["public"]["Enums"]["load_rule"];
					load_value?: number | null;
					position?: number;
					rep_max?: number | null;
					rep_min?: number | null;
					rest_seconds?: number | null;
					slot_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "set_prescriptions_slot_id_fkey";
						columns: ["slot_id"];
						isOneToOne: false;
						referencedRelation: "slots";
						referencedColumns: ["id"];
					},
				];
			};
			slot_alternatives: {
				Row: {
					hold_seconds: number | null;
					label: string | null;
					load_kg: number | null;
					movement_id: string;
					position: number;
					reason: Database["public"]["Enums"]["alternative_reason"] | null;
					rep_max: number | null;
					rep_min: number | null;
					set_count: number | null;
					slot_id: string;
				};
				ComputedFields: never;
				Insert: {
					hold_seconds?: number | null;
					label?: string | null;
					load_kg?: number | null;
					movement_id: string;
					position: number;
					reason?: Database["public"]["Enums"]["alternative_reason"] | null;
					rep_max?: number | null;
					rep_min?: number | null;
					set_count?: number | null;
					slot_id: string;
				};
				Update: {
					hold_seconds?: number | null;
					label?: string | null;
					load_kg?: number | null;
					movement_id?: string;
					position?: number;
					reason?: Database["public"]["Enums"]["alternative_reason"] | null;
					rep_max?: number | null;
					rep_min?: number | null;
					set_count?: number | null;
					slot_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "slot_alternatives_movement_id_fkey";
						columns: ["movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "slot_alternatives_slot_id_fkey";
						columns: ["slot_id"];
						isOneToOne: false;
						referencedRelation: "slots";
						referencedColumns: ["id"];
					},
				];
			};
			slots: {
				Row: {
					created_at: string;
					cues: Json | null;
					effort_cap: number | null;
					finisher_count: number | null;
					finisher_kind: Database["public"]["Enums"]["finisher_kind"] | null;
					finisher_load_step: number | null;
					finisher_movement_id: string | null;
					finisher_rest_seconds: number | null;
					id: string;
					is_key_lift: boolean;
					movement_id: string;
					note: string | null;
					position: number;
					program_day_id: string;
					progression_rule: Database["public"]["Enums"]["progression_rule"];
					progression_step: number | null;
					rest_per_side: boolean;
					rest_seconds: number | null;
					superset_group: number | null;
					tempo: string | null;
					tolerance: Json | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					cues?: Json | null;
					effort_cap?: number | null;
					finisher_count?: number | null;
					finisher_kind?: Database["public"]["Enums"]["finisher_kind"] | null;
					finisher_load_step?: number | null;
					finisher_movement_id?: string | null;
					finisher_rest_seconds?: number | null;
					id?: string;
					is_key_lift?: boolean;
					movement_id: string;
					note?: string | null;
					position: number;
					program_day_id: string;
					progression_rule?: Database["public"]["Enums"]["progression_rule"];
					progression_step?: number | null;
					rest_per_side?: boolean;
					rest_seconds?: number | null;
					superset_group?: number | null;
					tempo?: string | null;
					tolerance?: Json | null;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					cues?: Json | null;
					effort_cap?: number | null;
					finisher_count?: number | null;
					finisher_kind?: Database["public"]["Enums"]["finisher_kind"] | null;
					finisher_load_step?: number | null;
					finisher_movement_id?: string | null;
					finisher_rest_seconds?: number | null;
					id?: string;
					is_key_lift?: boolean;
					movement_id?: string;
					note?: string | null;
					position?: number;
					program_day_id?: string;
					progression_rule?: Database["public"]["Enums"]["progression_rule"];
					progression_step?: number | null;
					rest_per_side?: boolean;
					rest_seconds?: number | null;
					superset_group?: number | null;
					tempo?: string | null;
					tolerance?: Json | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "slots_finisher_movement_id_fkey";
						columns: ["finisher_movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "slots_movement_id_fkey";
						columns: ["movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "slots_program_day_id_fkey";
						columns: ["program_day_id"];
						isOneToOne: false;
						referencedRelation: "program_days";
						referencedColumns: ["id"];
					},
				];
			};
			trophies: {
				Row: {
					achieved: boolean;
					awarded_at: string | null;
					body_weight: number | null;
					created_at: string;
					description: string;
					id: string;
					level: number;
					logged_exercise_id: string | null;
					movement_id: string;
					name: string;
					owner_id: string;
					reps_goal: number | null;
					reps_user: number;
					reward_text: string | null;
					trophy_type: Database["public"]["Enums"]["trophy_type"];
					updated_at: string;
					weight_multiplier: number | null;
					weight_user: number;
				};
				ComputedFields: never;
				Insert: {
					achieved?: boolean;
					awarded_at?: string | null;
					body_weight?: number | null;
					created_at?: string;
					description: string;
					id?: string;
					level: number;
					logged_exercise_id?: string | null;
					movement_id: string;
					name: string;
					owner_id: string;
					reps_goal?: number | null;
					reps_user?: number;
					reward_text?: string | null;
					trophy_type: Database["public"]["Enums"]["trophy_type"];
					updated_at?: string;
					weight_multiplier?: number | null;
					weight_user?: number;
				};
				Update: {
					achieved?: boolean;
					awarded_at?: string | null;
					body_weight?: number | null;
					created_at?: string;
					description?: string;
					id?: string;
					level?: number;
					logged_exercise_id?: string | null;
					movement_id?: string;
					name?: string;
					owner_id?: string;
					reps_goal?: number | null;
					reps_user?: number;
					reward_text?: string | null;
					trophy_type?: Database["public"]["Enums"]["trophy_type"];
					updated_at?: string;
					weight_multiplier?: number | null;
					weight_user?: number;
				};
				Relationships: [
					{
						foreignKeyName: "trophies_logged_exercise_id_fkey";
						columns: ["logged_exercise_id"];
						isOneToOne: false;
						referencedRelation: "logged_exercises";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "trophies_movement_id_fkey";
						columns: ["movement_id"];
						isOneToOne: false;
						referencedRelation: "movements";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "trophies_owner_id_fkey";
						columns: ["owner_id"];
						isOneToOne: false;
						referencedRelation: "profiles";
						referencedColumns: ["id"];
					},
				];
			};
			trophy_definitions: {
				Row: {
					description: string;
					exercise_key: string;
					level: number;
					reps_goal: number;
					reward_text: string | null;
					trophy_type: Database["public"]["Enums"]["trophy_type"];
					weight_multiplier: number;
				};
				ComputedFields: never;
				Insert: {
					description: string;
					exercise_key: string;
					level: number;
					reps_goal: number;
					reward_text?: string | null;
					trophy_type: Database["public"]["Enums"]["trophy_type"];
					weight_multiplier: number;
				};
				Update: {
					description?: string;
					exercise_key?: string;
					level?: number;
					reps_goal?: number;
					reward_text?: string | null;
					trophy_type?: Database["public"]["Enums"]["trophy_type"];
					weight_multiplier?: number;
				};
				Relationships: [
					{
						foreignKeyName: "trophy_definitions_exercise_key_fkey";
						columns: ["exercise_key"];
						isOneToOne: false;
						referencedRelation: "default_exercise_types";
						referencedColumns: ["key"];
					},
				];
			};
		};
		Views: {
			[_ in never]: never;
		};
		Functions: {
			create_program: {
				Args: { p_day_name: string; p_name: string };
				Returns: string;
			};
			delete_account: { Args: Record<PropertyKey, never>; Returns: undefined };
			ensure_profile: {
				Args: Record<PropertyKey, never>;
				Returns: {
					active_plan_id: string | null;
					active_program_id: string | null;
					created_at: string;
					email: string | null;
					first_name: string | null;
					has_seen_onboarding: boolean;
					id: string;
					last_name: string | null;
					updated_at: string;
				};
				SetofOptions: {
					from: "*";
					to: "profiles";
					isOneToOne: true;
					isSetofReturn: false;
				};
			};
			save_exercise: {
				Args: {
					p_comment?: string;
					p_effort?: number;
					p_feel?: Json;
					p_id?: string;
					p_movement_id: string;
					p_session_id?: string;
					p_sets: Json;
					p_slot_id?: string;
				};
				Returns: Json;
			};
			save_pathway: {
				Args: { p_id: string; p_pathway: Json };
				Returns: string;
			};
			save_program_day: {
				Args: { p_day_id: string; p_slots: Json };
				Returns: string;
			};
			save_slot: {
				Args: { p_sets: Json; p_slot: Json; p_slot_id: string };
				Returns: string;
			};
		};
		Enums: {
			alternative_reason:
				| "preference"
				| "equipment"
				| "pain"
				| "stagnation"
				| "connection";
			body_side: "left" | "right";
			criterion_aggregate:
				| "average"
				| "sum"
				| "min"
				| "max"
				| "matching_days"
				| "consecutive_days"
				| "starts";
			criterion_comparator: "lte" | "gte";
			criterion_kind:
				| "indicator"
				| "sessions"
				| "min_days"
				| "manual"
				| "performance"
				| "episode";
			criterion_reference: "value" | "baseline";
			criterion_reference_mode: "absolute" | "percent";
			criterion_role: "advance" | "watch";
			day_cadence: "free" | "per_day" | "per_week";
			execution_mode: "guided" | "quick";
			finisher_kind: "drop_sets" | "cheat_reps" | "switch" | "mini_sets";
			goal_horizon: "short" | "medium" | "long";
			goal_target_kind:
				| "manual"
				| "indicator"
				| "stage"
				| "sessions"
				| "performance";
			indicator_cadence: "daily" | "weekly" | "periodic";
			indicator_kind: "scale" | "number" | "yes_no" | "choice";
			load_rule: "none" | "same" | "percent" | "step";
			load_type: "external" | "bodyweight_plus" | "assisted" | "none";
			movement_measure: "reps" | "duration";
			performance_metric: "reps" | "duration" | "weight";
			reference_statistic: "mean" | "median";
			progression_rule:
				| "per_set"
				| "all_sets"
				| "manual"
				| "duration"
				| "volume_then_load";
			session_measure: "sessions" | "active_days" | "adherence";
			session_type:
				| "Upper A"
				| "Lower"
				| "Upper B"
				| "Other"
				| "Séance A"
				| "Séance B";
			set_kind: "warmup" | "working" | "drop" | "cheat" | "switch" | "mini";
			transition_kind: "start" | "advance" | "retreat" | "jump" | "finish";
			trophy_type:
				| "silver"
				| "gold"
				| "platinum"
				| "diamond"
				| "master"
				| "grand master"
				| "challenger";
			watch_action: "alert" | "retreat";
		};
		CompositeTypes: {
			[_ in never]: never;
		};
	};
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
	keyof Database,
	"public"
>];

export type Tables<
	DefaultSchemaTableNameOrOptions extends
		| keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
				DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
		: never = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
			DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
			Row: infer R;
		}
		? R
		: never
	: DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
				DefaultSchema["Views"])
		? (DefaultSchema["Tables"] &
				DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
				Row: infer R;
			}
			? R
			: never
		: never;

export type TablesInsert<
	DefaultSchemaTableNameOrOptions extends
		| keyof DefaultSchema["Tables"]
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Insert: infer I;
		}
		? I
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Insert: infer I;
			}
			? I
			: never
		: never;

export type TablesUpdate<
	DefaultSchemaTableNameOrOptions extends
		| keyof DefaultSchema["Tables"]
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Update: infer U;
		}
		? U
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Update: infer U;
			}
			? U
			: never
		: never;

export type Enums<
	DefaultSchemaEnumNameOrOptions extends
		| keyof DefaultSchema["Enums"]
		| { schema: keyof DatabaseWithoutInternals },
	EnumName extends DefaultSchemaEnumNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
		: never = never,
> = DefaultSchemaEnumNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
	: DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
		? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
		: never;

export type CompositeTypes<
	PublicCompositeTypeNameOrOptions extends
		| keyof DefaultSchema["CompositeTypes"]
		| { schema: keyof DatabaseWithoutInternals },
	CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
		: never = never,
> = PublicCompositeTypeNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
	: PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
		? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
		: never;

export const Constants = {
	public: {
		Enums: {
			alternative_reason: [
				"preference",
				"equipment",
				"pain",
				"stagnation",
				"connection",
			],
			body_side: ["left", "right"],
			criterion_aggregate: [
				"average",
				"sum",
				"min",
				"max",
				"matching_days",
				"consecutive_days",
				"starts",
			],
			criterion_comparator: ["lte", "gte"],
			criterion_kind: [
				"indicator",
				"sessions",
				"min_days",
				"manual",
				"performance",
				"episode",
			],
			criterion_reference: ["value", "baseline"],
			criterion_reference_mode: ["absolute", "percent"],
			criterion_role: ["advance", "watch"],
			day_cadence: ["free", "per_day", "per_week"],
			execution_mode: ["guided", "quick"],
			finisher_kind: ["drop_sets", "cheat_reps", "switch", "mini_sets"],
			goal_horizon: ["short", "medium", "long"],
			goal_target_kind: [
				"manual",
				"indicator",
				"stage",
				"sessions",
				"performance",
			],
			indicator_cadence: ["daily", "weekly", "periodic"],
			indicator_kind: ["scale", "number", "yes_no", "choice"],
			load_rule: ["none", "same", "percent", "step"],
			load_type: ["external", "bodyweight_plus", "assisted", "none"],
			movement_measure: ["reps", "duration"],
			performance_metric: ["reps", "duration", "weight"],
			reference_statistic: ["mean", "median"],
			progression_rule: [
				"per_set",
				"all_sets",
				"manual",
				"duration",
				"volume_then_load",
			],
			session_measure: ["sessions", "active_days", "adherence"],
			session_type: [
				"Upper A",
				"Lower",
				"Upper B",
				"Other",
				"Séance A",
				"Séance B",
			],
			set_kind: ["warmup", "working", "drop", "cheat", "switch", "mini"],
			transition_kind: ["start", "advance", "retreat", "jump", "finish"],
			trophy_type: [
				"silver",
				"gold",
				"platinum",
				"diamond",
				"master",
				"grand master",
				"challenger",
			],
			watch_action: ["alert", "retreat"],
		},
	},
} as const;
