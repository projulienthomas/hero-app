import { Button, Input } from "heroui-native";
import { useState } from "react";
import { Alert, View } from "react-native";

import { Chip } from "@/components/chip";
import { Text } from "@/components/ui/text";
import type { Indicator } from "@/lib/journal/indicators";
import { parseNumberInput } from "@/lib/journal/values";
import {
	cleanCriterion,
	criterionProblem,
	LABEL_MAX,
	newCriterion,
	type CriterionDraft,
	type GroupDraft,
} from "@/lib/pathway/document";
import { ruleText } from "@/lib/pathway/explain";
import type {
	CriterionAggregate,
	CriterionKind,
	SessionMeasure,
} from "@/lib/pathway/model";

const KINDS: { value: CriterionKind; label: string; help: string }[] = [
	{
		value: "indicator",
		label: "Indicateur",
		help: "Une valeur de ton journal sur une fenêtre de jours.",
	},
	{
		value: "sessions",
		label: "Séances",
		help: "Des séances faites, des jours avec séance ou l’assiduité.",
	},
	{
		value: "min_days",
		label: "Durée minimale",
		help: "Un nombre de jours passés dans l’étape.",
	},
	{
		value: "manual",
		label: "À confirmer",
		help: "Une phrase que tu confirmes toi-même ; jamais cochée par l’application.",
	},
];

const AGGREGATES: { value: CriterionAggregate; label: string }[] = [
	{ value: "average", label: "Moyenne" },
	{ value: "matching_days", label: "Jours au seuil" },
	{ value: "sum", label: "Total" },
	{ value: "min", label: "Plus basse" },
	{ value: "max", label: "Plus haute" },
];

const MEASURES: { value: SessionMeasure; label: string }[] = [
	{ value: "sessions", label: "Séances" },
	{ value: "active_days", label: "Jours avec séance" },
	{ value: "adherence", label: "Assiduité (%)" },
];

type NumberField =
	| "threshold"
	| "window_days"
	| "min_entries"
	| "count_min"
	| "count_max";

const NUMBER_FIELDS: NumberField[] = [
	"threshold",
	"window_days",
	"min_entries",
	"count_min",
	"count_max",
];

const textOf = (value: number | null) =>
	value === null ? "" : String(value).replace(".", ",");

const textsOf = (draft: CriterionDraft): Record<NumberField, string> => ({
	threshold: textOf(draft.threshold),
	window_days: textOf(draft.window_days),
	min_entries: textOf(draft.min_entries),
	count_min: textOf(draft.count_min),
	count_max: textOf(draft.count_max),
});

function NumberInput(props: {
	label: string;
	value: string;
	onChange: (text: string) => void;
	placeholder?: string;
}) {
	return (
		<View className="flex-1 gap-1">
			<Text className="text-xs text-muted">{props.label}</Text>
			<Input
				variant="secondary"
				value={props.value}
				onChangeText={props.onChange}
				placeholder={props.placeholder}
				keyboardType="numbers-and-punctuation"
				returnKeyType="done"
			/>
		</View>
	);
}

function Choices<T extends string | null>(props: {
	options: { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<View className="flex-row flex-wrap gap-2">
			{props.options.map((option) => (
				<Chip
					key={option.value ?? "none"}
					label={option.label}
					isSelected={props.value === option.value}
					onPress={() => props.onChange(option.value)}
				/>
			))}
		</View>
	);
}

// The form of one criterion or watch rule, inline in the stage editor: its kind (chosen at creation),
// the parameters of that kind, its group, and a preview of the sentence it will read as. Numbers are
// typed as text and checked against the same bounds as the database before the rule is kept.
export function CriterionForm(props: {
	initial: CriterionDraft;
	isNew: boolean;
	/** Indicators that can carry a threshold (not a choice), still entered */
	indicators: Pick<Indicator, "id" | "name" | "kind" | "unit" | "cadence">[];
	/** Program days a sessions criterion can count */
	days: { id: string; name: string }[];
	groups: GroupDraft[];
	hasBaseline: boolean;
	onSave: (criterion: CriterionDraft) => void;
	onCancel: () => void;
}) {
	const [draft, setDraft] = useState(props.initial);
	const [texts, setTexts] = useState(() => textsOf(props.initial));

	const watch = draft.role === "watch";
	const indicator =
		props.indicators.find((item) => item.id === draft.indicator_id) ?? null;
	const setText = (field: NumberField) => (text: string) =>
		setTexts({ ...texts, [field]: text });

	// The draft with the numbers as typed (null for what does not parse)
	const parsed = (): CriterionDraft | "invalid" => {
		const values: Partial<Record<NumberField, number | null>> = {};
		for (const field of NUMBER_FIELDS) {
			const value = parseNumberInput(texts[field]);
			if (value === "invalid") return "invalid";
			values[field] = value;
		}
		return cleanCriterion({ ...draft, ...values });
	};
	const preview = parsed();

	const save = () => {
		if (preview === "invalid") {
			Alert.alert("Critère", "Un des nombres n’est pas valide.");
			return;
		}
		const problem = criterionProblem(preview, {
			weekly: indicator?.cadence === "weekly",
			hasBaseline: props.hasBaseline,
		});
		if (problem) {
			Alert.alert(watch ? "Point de vigilance" : "Critère", problem);
			return;
		}
		props.onSave(preview);
	};

	const kinds = KINDS.filter((kind) => !(watch && kind.value === "min_days"));

	return (
		<View className="gap-4 rounded-2xl border border-accent bg-surface p-4">
			<Text className="text-base font-semibold">
				{props.isNew
					? watch
						? "Nouveau point de vigilance"
						: "Nouveau critère"
					: watch
						? "Point de vigilance"
						: "Critère"}
			</Text>

			{props.isNew ? (
				<View className="gap-2">
					<Choices
						options={kinds}
						value={draft.kind}
						onChange={(kind) => {
							// Each kind starts from neutral values of its own
							const next = {
								...newCriterion(draft.id, kind, draft.role),
								group_id: draft.group_id,
							};
							setDraft(next);
							setTexts(textsOf(next));
						}}
					/>
					<Text className="text-sm text-muted">
						{KINDS.find((kind) => kind.value === draft.kind)?.help}
					</Text>
				</View>
			) : null}

			{draft.kind === "indicator" && (
				<View className="gap-3">
					{props.indicators.length === 0 ? (
						<Text className="text-sm text-muted">
							Aucun indicateur à seuil : crée d’abord un indicateur dans le
							journal.
						</Text>
					) : (
						<Choices
							options={props.indicators.map((item) => ({
								value: item.id,
								label: item.name,
							}))}
							value={draft.indicator_id ?? ""}
							onChange={(id) => setDraft({ ...draft, indicator_id: id })}
						/>
					)}
					<Choices
						options={AGGREGATES}
						value={draft.aggregate ?? "average"}
						onChange={(aggregate) => setDraft({ ...draft, aggregate })}
					/>
					<Choices
						options={[
							{ value: "lte", label: "ou moins" },
							{ value: "gte", label: "ou plus" },
						]}
						value={draft.comparator ?? "lte"}
						onChange={(comparator) => setDraft({ ...draft, comparator })}
					/>
					{draft.aggregate === "average" && props.hasBaseline && (
						<Choices
							options={[
								{ value: "value", label: "Valeur" },
								{ value: "baseline", label: "Écart avec la référence" },
							]}
							value={draft.reference}
							onChange={(reference) => setDraft({ ...draft, reference })}
						/>
					)}
					<View className="flex-row gap-2">
						<NumberInput
							label={draft.reference === "baseline" ? "Écart" : "Seuil"}
							value={texts.threshold}
							onChange={setText("threshold")}
						/>
						<NumberInput
							label="Fenêtre (jours)"
							value={texts.window_days}
							onChange={setText("window_days")}
						/>
						<NumberInput
							label="Valeurs nécessaires"
							value={texts.min_entries}
							onChange={setText("min_entries")}
						/>
					</View>
					{draft.aggregate === "matching_days" && (
						<View className="flex-row gap-2">
							<NumberInput
								label="Au moins (jours)"
								value={texts.count_min}
								onChange={setText("count_min")}
							/>
							<NumberInput
								label="Au plus (jours)"
								value={texts.count_max}
								onChange={setText("count_max")}
							/>
						</View>
					)}
				</View>
			)}

			{draft.kind === "sessions" && (
				<View className="gap-3">
					<Choices
						options={MEASURES}
						value={draft.session_measure ?? "sessions"}
						onChange={(session_measure) =>
							setDraft({ ...draft, session_measure })
						}
					/>
					<Choices
						options={[
							{ value: "", label: "Jours de l’étape" },
							...props.days.map((day) => ({ value: day.id, label: day.name })),
						]}
						value={draft.program_day_id ?? ""}
						onChange={(id) =>
							setDraft({ ...draft, program_day_id: id === "" ? null : id })
						}
					/>
					<View className="flex-row gap-2">
						{draft.session_measure === "adherence" ? (
							<NumberInput
								label="Pourcentage"
								value={texts.threshold}
								onChange={setText("threshold")}
							/>
						) : (
							<NumberInput
								label="Au moins"
								value={texts.count_min}
								onChange={setText("count_min")}
							/>
						)}
						<NumberInput
							label="Fenêtre (jours)"
							value={texts.window_days}
							onChange={setText("window_days")}
							placeholder={
								draft.session_measure === "adherence" ? "" : "Toute l’étape"
							}
						/>
					</View>
				</View>
			)}

			{draft.kind === "min_days" && (
				<View className="flex-row">
					<NumberInput
						label="Jours dans l’étape"
						value={texts.count_min}
						onChange={setText("count_min")}
					/>
				</View>
			)}

			{(draft.kind === "manual" || watch) && (
				<View className="gap-1">
					<Text className="text-xs text-muted">
						{draft.kind === "manual"
							? watch
								? "Repère à garder en tête"
								: "Ce que tu confirmeras"
							: "Message affiché quand la règle se déclenche"}
					</Text>
					<Input
						value={draft.label ?? ""}
						onChangeText={(label) => setDraft({ ...draft, label })}
						maxLength={LABEL_MAX}
						placeholder={
							draft.kind === "manual" ? "Point A vérifié" : "Message"
						}
					/>
				</View>
			)}

			{watch && draft.kind !== "manual" && (
				<Choices
					options={[
						{ value: "alert", label: "Alerte" },
						{ value: "retreat", label: "Proposer l’étape précédente" },
					]}
					value={draft.watch_action ?? "alert"}
					onChange={(watch_action) => setDraft({ ...draft, watch_action })}
				/>
			)}

			{!watch && props.groups.length > 0 && (
				<View className="gap-2">
					<Text className="text-xs text-muted">Groupe</Text>
					<Choices
						options={[
							{ value: "", label: "Aucun : toujours requis" },
							...props.groups.map((group, index) => ({
								value: group.id,
								label: group.label ?? `Groupe ${index + 1}`,
							})),
						]}
						value={draft.group_id ?? ""}
						onChange={(id) =>
							setDraft({ ...draft, group_id: id === "" ? null : id })
						}
					/>
				</View>
			)}

			{preview !== "invalid" && (
				<View className="rounded-xl bg-default p-3">
					<Text className="text-xs text-muted">Aperçu</Text>
					<Text className="text-sm">
						{ruleText(
							{
								...preview,
								stage_id: null,
								position: 0,
								confirmed_on: null,
							},
							{
								indicator,
								dayName:
									props.days.find((day) => day.id === preview.program_day_id)
										?.name ?? null,
							},
						) || "…"}
					</Text>
				</View>
			)}

			<View className="flex-row justify-end gap-2">
				<Button variant="ghost" onPress={props.onCancel}>
					<Button.Label>Annuler</Button.Label>
				</Button>
				<Button onPress={save}>
					<Button.Label>Garder</Button.Label>
				</Button>
			</View>
		</View>
	);
}
