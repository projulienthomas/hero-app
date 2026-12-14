import { randomUUID } from "expo-crypto";
import { Host, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import { Archive } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { isSameForm } from "@/lib/form";
import {
	DEFAULT_PLAN_NAME,
	PLAN_NAME_MAX,
	PLAN_NOTE_MAX,
	planNameIssue,
} from "@/lib/plan/resolve";
import { useIndicators } from "@/lib/queries/journal";
import { usePathways } from "@/lib/queries/pathways";
import {
	useCreatePlan,
	useDeletePlan,
	usePlans,
	useSetPlanOf,
	useUpdatePlan,
} from "@/lib/queries/plans";
import { useProfile } from "@/lib/queries/profile";
import { usePrograms } from "@/lib/queries/programs";
import type { PlanRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";

type Item = {
	id: string;
	name: string;
	plan_id?: string | null;
	archived_at: string | null;
};

// One program, pathway or indicator and whether it is in this plan. Written at once, apart from the
// form: an item out of every plan shows with all of them.
function ItemSwitch(props: {
	item: Item;
	planId: string;
	plans: PlanRow[];
	onChange: (planId: string | null) => void;
}) {
	const owner = props.item.plan_id ?? null;
	const other =
		owner && owner !== props.planId
			? (props.plans.find((plan) => plan.id === owner)?.name ?? null)
			: null;
	return (
		<View className="flex-row items-center justify-between gap-4 py-2">
			<View className="flex-1">
				<Text className="text-base">{props.item.name}</Text>
				<Text className="text-sm text-muted">
					{owner === props.planId
						? "Dans ce plan"
						: other
							? `Dans « ${other} »`
							: "Avec tous les plans"}
				</Text>
			</View>
			<Host matchContents>
				<Switch
					value={owner === props.planId}
					onValueChange={(inPlan) =>
						props.onChange(inPlan ? props.planId : null)
					}
				/>
			</Host>
		</View>
	);
}

function ItemSection(props: {
	title: string;
	items: Item[];
	planId: string;
	plans: PlanRow[];
	onChange: (id: string, planId: string | null) => void;
}) {
	const items = props.items.filter((item) => item.archived_at === null);
	if (items.length === 0) return null;
	return (
		<View className="gap-1">
			<Text className="text-lg font-semibold">{props.title}</Text>
			{items.map((item) => (
				<ItemSwitch
					key={item.id}
					item={item}
					planId={props.planId}
					plans={props.plans}
					onChange={(planId) => props.onChange(item.id, planId)}
				/>
			))}
		</View>
	);
}

type Draft = { name: string; note: string; makeActive: boolean };

function PlanForm(props: { plan: PlanRow | null; plans: PlanRow[] }) {
	const router = useRouter();
	const colors = useThemeColors();
	const profile = useProfile();
	const programs = usePrograms();
	const pathways = usePathways();
	const indicators = useIndicators();
	const createPlan = useCreatePlan();
	const updatePlan = useUpdatePlan();
	const deletePlan = useDeletePlan();
	const setPlanOf = useSetPlanOf();
	const existing = props.plan;
	const [initial] = useState<Draft>(() => ({
		name: existing?.name ?? (props.plans.length === 0 ? DEFAULT_PLAN_NAME : ""),
		note: existing?.note ?? "",
		makeActive: true,
	}));
	const [draft, setDraft] = useState(initial);
	const [newId] = useState(() => randomUUID());
	const [submitted, setSubmitted] = useState(false);
	const scroll = useFormScroll();

	const isDirty = !isSameForm(draft, initial);
	const guard = useUnsavedChangesGuard(isDirty);
	const nameIssue = submitted
		? planNameIssue(draft.name, props.plans, existing?.id ?? newId)
		: null;
	const isSaving = createPlan.isPending || updatePlan.isPending;
	const isActive =
		existing !== null && profile.data?.active_plan_id === existing.id;

	const fail = (fallback: string) => (error: unknown) =>
		Alert.alert("Erreur", errorMessage(error, fallback));

	const save = () => {
		if (isSaving) return;
		const issue = planNameIssue(draft.name, props.plans, existing?.id ?? newId);
		if (issue || draft.note.length > PLAN_NOTE_MAX) {
			setSubmitted(true);
			scroll.reveal("name");
			return;
		}
		const note = draft.note.trim() === "" ? null : draft.note.trim();
		const options = {
			onSuccess: () => guard.leave(() => router.back()),
			onError: fail("Impossible d’enregistrer le plan."),
		};
		if (existing) {
			updatePlan.mutate(
				{ id: existing.id, changes: { name: draft.name.trim(), note } },
				options,
			);
		} else {
			createPlan.mutate(
				{
					id: newId,
					name: draft.name.trim(),
					note,
					position: props.plans.length,
					makeActive:
						draft.makeActive ||
						!props.plans.some((plan) => plan.archived_at === null),
				},
				options,
			);
		}
	};

	const archive = () => {
		if (!existing) return;
		Alert.alert(
			`Archiver « ${existing.name} » ?`,
			"Il n’est plus suivi ; ses objectifs restent. Ses programmes, parcours et indicateurs ne changent pas.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Archiver",
					onPress: () =>
						updatePlan.mutate(
							{
								id: existing.id,
								changes: { archived_at: new Date().toISOString() },
							},
							{
								onSuccess: () => guard.leave(() => router.back()),
								onError: fail("Impossible d’archiver le plan."),
							},
						),
				},
			],
		);
	};

	const confirmDelete = () => {
		if (!existing) return;
		Alert.alert(
			`Supprimer « ${existing.name} » ?`,
			"Ses objectifs sont supprimés. Ses programmes, parcours et indicateurs restent, avec tous les plans.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deletePlan.mutate(existing.id, {
							onSuccess: () => guard.leave(() => router.back()),
							onError: fail("Impossible de supprimer le plan."),
						}),
				},
			],
		);
	};

	const move =
		(table: "programs" | "pathways" | "indicators") =>
		(id: string, planId: string | null) =>
			setPlanOf.mutate(
				{ table, id, planId },
				{ onError: fail("Impossible de déplacer l’élément.") },
			);

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				title={existing ? existing.name : "Nouveau plan"}
				canSave={!existing || isDirty}
				isSaving={isSaving}
				onSave={save}
				onCancel={() => router.back()}
			/>
			<View ref={scroll.field("name")} className="gap-2">
				<Text className="text-lg font-semibold">Nom</Text>
				<Input
					ref={scroll.input("name")}
					isInvalid={nameIssue !== null}
					value={draft.name}
					onChangeText={(name) => setDraft({ ...draft, name })}
					placeholder="Ce que tu suis en ce moment"
					maxLength={PLAN_NAME_MAX}
					autoFocus={!existing && draft.name === ""}
					returnKeyType="done"
				/>
				<FormError message={nameIssue} />
			</View>
			<View className="gap-2">
				<Text className="text-lg font-semibold">Note</Text>
				<TextArea
					value={draft.note}
					onChangeText={(note) => setDraft({ ...draft, note })}
					placeholder="Facultatif"
					maxLength={PLAN_NOTE_MAX}
				/>
			</View>
			{!existing && props.plans.some((plan) => plan.archived_at === null) && (
				<View className="flex-row items-center justify-between gap-4">
					<View className="flex-1">
						<Text className="text-lg font-semibold">Suivre ce plan</Text>
						<Text className="text-sm text-muted">
							L’app montre le plan suivi.
						</Text>
					</View>
					<Host matchContents>
						<Switch
							value={draft.makeActive}
							onValueChange={(makeActive) => setDraft({ ...draft, makeActive })}
						/>
					</Host>
				</View>
			)}

			{existing && (
				<>
					<Text className="text-sm text-muted">
						Ce qui n’est dans aucun plan apparaît avec tous les plans. Les
						changements ci-dessous sont enregistrés tout de suite.
					</Text>
					<ItemSection
						title="Programmes"
						items={programs.data ?? []}
						planId={existing.id}
						plans={props.plans}
						onChange={move("programs")}
					/>
					<ItemSection
						title="Parcours"
						items={pathways.data ?? []}
						planId={existing.id}
						plans={props.plans}
						onChange={move("pathways")}
					/>
					<ItemSection
						title="Indicateurs"
						items={indicators.data ?? []}
						planId={existing.id}
						plans={props.plans}
						onChange={move("indicators")}
					/>
					<View className="gap-2">
						{existing.archived_at === null && (
							<Button
								variant="secondary"
								isDisabled={updatePlan.isPending}
								onPress={archive}
							>
								<Archive size={16} color={colors.foreground} />
								<Button.Label>Archiver</Button.Label>
							</Button>
						)}
						{isActive && (
							<Text className="text-xs text-muted">
								Archivé, le plan suivi passe au suivant.
							</Text>
						)}
						<Button
							variant="danger-soft"
							isDisabled={deletePlan.isPending}
							onPress={confirmDelete}
						>
							<Button.Label>Supprimer le plan</Button.Label>
						</Button>
					</View>
				</>
			)}
		</FormScreen>
	);
}

// Creates a plan (`/plan-edit/new`) or edits one: its name and note, and what it holds
export default function PlanEditScreen() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const colors = useThemeColors();
	const plans = usePlans();

	if (plans.isLoading) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<CloseHeader onClose={() => router.back()} />
				<ActivityIndicator color={colors.mutedForeground} />
			</View>
		);
	}
	const existing =
		(plans.data ?? []).find((plan) => plan.id === params.id) ?? null;
	if (!plans.data || (params.id !== "new" && !existing)) {
		return (
			<View className="flex-1 items-center justify-center bg-background p-6">
				<CloseHeader onClose={() => router.back()} />
				<Text className="text-center text-muted">
					{plans.error
						? errorMessage(plans.error, "Impossible de charger le plan.")
						: "Ce plan n’existe plus."}
				</Text>
			</View>
		);
	}
	return <PlanForm plan={existing} plans={plans.data} />;
}
