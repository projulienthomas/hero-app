import { Button, Input } from "heroui-native";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Chip } from "@/components/chip";
import { FormError } from "@/components/form-error";
import type { FormScroll } from "@/components/form-screen";
import { MovementPicker } from "@/components/movement-picker";
import { Text } from "@/components/ui/text";
import { isSameForm } from "@/lib/form";
import type { Indicator } from "@/lib/journal/indicators";
import {
	criterionIssue,
	LABEL_MAX,
	newCriterion,
	type CriterionDraft,
	type CriterionField,
	type GroupDraft,
} from "@/lib/pathway/document";
import {
	criterionFromTexts,
	type AdvancedNumberField,
	type CriterionNumberField,
	type PerformanceNumberField,
} from "@/lib/pathway/editor-checks";
import { ruleText } from "@/lib/pathway/explain";
import type {
	CriterionAggregate,
	CriterionKind,
	PerformanceMetric,
	SessionMeasure,
} from "@/lib/pathway/model";
import type { Movement } from "@/lib/queries/types";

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
		value: "performance",
		label: "Performance",
		help: "Des séries d’un mouvement enregistrées en séance : rempli dès qu’une séance les contient.",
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
	{ value: "consecutive_days", label: "Jours de suite" },
	{ value: "sum", label: "Total" },
	{ value: "min", label: "Plus basse" },
	{ value: "max", label: "Plus haute" },
];

const METRICS: { value: PerformanceMetric; label: string }[] = [
	{ value: "reps", label: "Répétitions" },
	{ value: "duration", label: "Durée" },
	{ value: "weight", label: "Charge" },
];

const MEASURES: { value: SessionMeasure; label: string }[] = [
	{ value: "sessions", label: "Séances" },
	{ value: "active_days", label: "Jours avec séance" },
	{ value: "adherence", label: "Assiduité (%)" },
];

type NumberField =
	| CriterionNumberField
	| PerformanceNumberField
	| AdvancedNumberField;

const textOf = (value: number | null) =>
	value === null ? "" : String(value).replace(".", ",");

const textsOf = (draft: CriterionDraft): Record<NumberField, string> => ({
	threshold: textOf(draft.threshold),
	window_days: textOf(draft.window_days),
	min_entries: textOf(draft.min_entries),
	count_min: textOf(draft.count_min),
	count_max: textOf(draft.count_max),
	perf_sets: textOf(draft.perf_sets),
	perf_reps: textOf(draft.perf_reps),
	perf_weight: textOf(draft.perf_weight),
	perf_duration_seconds: textOf(draft.perf_duration_seconds),
	reference_days: textOf(draft.reference_days),
	end_threshold: textOf(draft.end_threshold),
	end_count: textOf(draft.end_count),
});

function NumberInput(props: {
	label: string;
	value: string;
	onChange: (text: string) => void;
	placeholder?: string;
	isInvalid?: boolean;
	attachInput?: (node: { focus: () => void } | null) => void;
}) {
	return (
		<View className="flex-1 gap-1">
			<Text className="text-xs text-muted">{props.label}</Text>
			<Input
				ref={(node: { focus: () => void } | null) => props.attachInput?.(node)}
				isInvalid={props.isInvalid}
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
	/** Indicators that can carry a threshold (not a choice), still entered; a yes / no one can mark the
	 * days a reference leaves out */
	indicators: Pick<Indicator, "id" | "name" | "kind" | "unit" | "cadence">[];
	/** Program days a sessions criterion can count */
	days: { id: string; name: string }[];
	/** The movements a performance criterion can read: the user's and the library (none: a watch rule) */
	movements?: Movement[];
	groups: GroupDraft[];
	hasBaseline: boolean;
	/** An episode: the names of the watch rules it reads, for its sentence */
	ruleNames?: string[];
	onSave: (criterion: CriterionDraft) => void;
	onCancel: () => void;
	/** The screen's fields, to scroll to a problem; this form's are named `criterion:<field>` */
	scroll?: FormScroll;
	/** Whether the criterion differs from what it was when the form opened */
	onDirtyChange?: (isDirty: boolean) => void;
}) {
	const [draft, setDraft] = useState(props.initial);
	const [texts, setTexts] = useState(() => textsOf(props.initial));
	// Problems are shown once "Garder" was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);

	// The movement list opens to choose one, and closes once chosen
	const [picking, setPicking] = useState(false);

	const watch = draft.role === "watch";
	const indicator =
		props.indicators.find((item) => item.id === draft.indicator_id) ?? null;
	const movements = props.movements ?? [];
	const movement =
		movements.find((item) => item.id === draft.movement_id) ?? null;
	const metric = draft.perf_metric ?? "reps";
	// The reference: a mean read against the pathway's period or the days before, or each day of a run
	const withReference =
		draft.aggregate === "average" || draft.aggregate === "consecutive_days";
	const yesNo = props.indicators.filter((item) => item.kind === "yes_no");
	const setText = (field: NumberField) => (text: string) =>
		setTexts({ ...texts, [field]: text });
	const isDirty =
		!isSameForm(draft, props.initial) ||
		!isSameForm(texts, textsOf(props.initial));

	// The criterion with the numbers as typed, or the first number that does not parse
	const parsed = criterionFromTexts(draft, texts);
	const preview = "message" in parsed ? null : parsed;
	const problem = (): { field: CriterionField; message: string } | null =>
		preview
			? criterionIssue(preview, {
					weekly: indicator?.cadence === "weekly",
					hasBaseline: props.hasBaseline,
				})
			: "message" in parsed
				? parsed
				: null;
	const shown = submitted ? problem() : null;

	// The fields on screen for this kind; a problem elsewhere is shown at the end of the form
	const visible = new Set<CriterionField>(["kind"]);
	if (draft.kind === "manual" || watch) visible.add("label");
	if (draft.kind === "indicator") {
		visible.add("indicator_id");
		visible.add("aggregate");
		visible.add("reference");
		visible.add("threshold");
		visible.add("window_days");
		visible.add("min_entries");
		if (draft.aggregate === "matching_days") {
			visible.add("count_min");
			visible.add("count_max");
		}
		if (draft.reference === "baseline") visible.add("reference_days");
		if (draft.aggregate === "consecutive_days") {
			visible.add("count_min");
			visible.add("end");
		}
	}
	if (draft.kind === "sessions") {
		visible.add(
			draft.session_measure === "adherence" ? "threshold" : "count_min",
		);
		visible.add("window_days");
	}
	if (draft.kind === "min_days") visible.add("count_min");
	if (draft.kind === "performance") {
		visible.add("movement_id");
		visible.add("perf_sets");
		visible.add("perf_target");
		visible.add("perf_condition");
		visible.add("window_days");
	}

	const errorFor = (field: CriterionField) =>
		shown?.field === field ? shown.message : null;
	const fieldName = (field: CriterionField) => `criterion:${field}`;
	const fieldAt = (...fields: CriterionField[]) =>
		props.scroll?.field(...fields.map(fieldName));
	const inputAt = (field: CriterionField) =>
		props.scroll?.input(fieldName(field));

	const save = () => {
		const found = problem();
		if (found) {
			setSubmitted(true);
			props.scroll?.reveal(
				fieldName(visible.has(found.field) ? found.field : "kind"),
			);
			return;
		}
		if (preview) props.onSave(preview);
	};

	useEffect(() => {
		props.onDirtyChange?.(isDirty);
	}, [isDirty]);

	// A minimal length and a performance only make a stage pass: never a watch rule
	const kinds = KINDS.filter(
		(kind) =>
			!(watch && (kind.value === "min_days" || kind.value === "performance")),
	);

	return (
		<View className="gap-4 rounded-card border border-accent bg-surface p-4">
			<View ref={fieldAt("kind")} className="gap-1">
				<Text className="text-base font-semibold">
					{props.isNew
						? watch
							? "Nouveau point de vigilance"
							: "Nouveau critère"
						: watch
							? "Point de vigilance"
							: "Critère"}
				</Text>
				<FormError message={errorFor("kind")} />
			</View>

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
					<View ref={fieldAt("indicator_id")} className="gap-1">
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
						<FormError message={errorFor("indicator_id")} />
					</View>
					<View ref={fieldAt("aggregate")} className="gap-1">
						<Choices
							options={AGGREGATES}
							value={draft.aggregate ?? "average"}
							onChange={(aggregate) => setDraft({ ...draft, aggregate })}
						/>
						<FormError message={errorFor("aggregate")} />
					</View>
					<View ref={fieldAt("reference")} className="gap-3">
						<Choices
							options={[
								{ value: "lte", label: "ou moins" },
								{ value: "gte", label: "ou plus" },
							]}
							value={draft.comparator ?? "lte"}
							onChange={(comparator) => setDraft({ ...draft, comparator })}
						/>
						{withReference && (
							<Choices
								options={[
									{ value: "value", label: "Valeur" },
									{ value: "baseline", label: "Écart avec la référence" },
								]}
								value={draft.reference}
								onChange={(reference) => {
									setDraft({ ...draft, reference });
									// Without the pathway's period, the reference is the days before
									if (
										reference === "baseline" &&
										!props.hasBaseline &&
										texts.reference_days === ""
									) {
										setTexts({ ...texts, reference_days: "14" });
									}
								}}
							/>
						)}
						{withReference && draft.reference === "baseline" && (
							<View ref={fieldAt("reference_days")} className="gap-3">
								<Choices
									options={[
										...(props.hasBaseline
											? [{ value: "fixed", label: "Période du parcours" }]
											: []),
										{ value: "rolling", label: "Jours précédents" },
									]}
									value={texts.reference_days === "" ? "fixed" : "rolling"}
									onChange={(source) =>
										setTexts({
											...texts,
											reference_days:
												source === "fixed" ? "" : texts.reference_days || "14",
										})
									}
								/>
								{texts.reference_days !== "" && (
									<View className="flex-row items-end gap-2">
										<NumberInput
											label="Jours de référence"
											value={texts.reference_days}
											onChange={setText("reference_days")}
											isInvalid={errorFor("reference_days") !== null}
											attachInput={inputAt("reference_days")}
										/>
										<View className="flex-1">
											<Choices
												options={[
													{ value: "mean", label: "Moyenne" },
													{ value: "median", label: "Médiane" },
												]}
												value={draft.reference_stat ?? "mean"}
												onChange={(reference_stat) =>
													setDraft({ ...draft, reference_stat })
												}
											/>
										</View>
									</View>
								)}
								{yesNo.length > 0 && (
									<View className="gap-1">
										<Text className="text-xs text-muted">
											Jours laissés hors de la référence
										</Text>
										<Choices
											options={[
												{ value: "", label: "Aucun" },
												...yesNo.map((item) => ({
													value: item.id,
													label: `« ${item.name} » à oui`,
												})),
											]}
											value={draft.exclude_indicator_id ?? ""}
											onChange={(id) =>
												setDraft({
													...draft,
													exclude_indicator_id: id === "" ? null : id,
												})
											}
										/>
									</View>
								)}
								<FormError message={errorFor("reference_days")} />
							</View>
						)}
						{withReference && draft.reference === "baseline" && (
							<Choices
								options={[
									{
										value: "absolute",
										label: indicator?.unit
											? `Écart en ${indicator.unit}`
											: "Écart en valeur",
									},
									{ value: "percent", label: "Écart en %" },
								]}
								value={draft.reference_mode}
								onChange={(reference_mode) =>
									setDraft({ ...draft, reference_mode })
								}
							/>
						)}
						<FormError message={errorFor("reference")} />
					</View>
					<View
						ref={fieldAt("threshold", "window_days", "min_entries")}
						className="gap-1"
					>
						<View className="flex-row gap-2">
							<NumberInput
								label={
									draft.reference !== "baseline"
										? "Seuil"
										: draft.reference_mode === "percent"
											? "Écart (%)"
											: "Écart"
								}
								value={texts.threshold}
								onChange={setText("threshold")}
								isInvalid={errorFor("threshold") !== null}
								attachInput={inputAt("threshold")}
							/>
							<NumberInput
								label="Fenêtre (jours)"
								value={texts.window_days}
								onChange={setText("window_days")}
								isInvalid={errorFor("window_days") !== null}
								attachInput={inputAt("window_days")}
							/>
							<NumberInput
								label="Valeurs nécessaires"
								value={texts.min_entries}
								onChange={setText("min_entries")}
								isInvalid={errorFor("min_entries") !== null}
								attachInput={inputAt("min_entries")}
							/>
						</View>
						<FormError
							message={
								errorFor("threshold") ??
								errorFor("window_days") ??
								errorFor("min_entries")
							}
						/>
					</View>
					{draft.aggregate === "consecutive_days" && (
						<View ref={fieldAt("count_min", "end")} className="gap-3">
							<View className="flex-row">
								<NumberInput
									label="Jours de suite"
									value={texts.count_min}
									onChange={setText("count_min")}
									isInvalid={errorFor("count_min") !== null}
									attachInput={inputAt("count_min")}
								/>
							</View>
							<FormError message={errorFor("count_min")} />
							<Choices
								options={[
									{
										value: "",
										label: "Fin dès que la condition ne tient plus",
									},
									{ value: "lte", label: "Fin : ou moins" },
									{ value: "gte", label: "Fin : ou plus" },
								]}
								value={draft.end_comparator ?? ""}
								onChange={(end) =>
									setDraft({
										...draft,
										end_comparator: end === "" ? null : end,
									})
								}
							/>
							{draft.end_comparator && (
								<View className="flex-row gap-2">
									<NumberInput
										label={
											draft.reference === "baseline"
												? "Écart de fin"
												: "Valeur de fin"
										}
										value={texts.end_threshold}
										onChange={setText("end_threshold")}
										isInvalid={errorFor("end") !== null}
										attachInput={inputAt("end")}
									/>
									<NumberInput
										label="Jours de suite"
										value={texts.end_count}
										onChange={setText("end_count")}
										isInvalid={errorFor("end") !== null}
									/>
								</View>
							)}
							<FormError message={errorFor("end")} />
						</View>
					)}
					{draft.aggregate === "matching_days" && (
						<View ref={fieldAt("count_min", "count_max")} className="gap-1">
							<View className="flex-row gap-2">
								<NumberInput
									label="Au moins (jours)"
									value={texts.count_min}
									onChange={setText("count_min")}
									isInvalid={errorFor("count_min") !== null}
									attachInput={inputAt("count_min")}
								/>
								<NumberInput
									label="Au plus (jours)"
									value={texts.count_max}
									onChange={setText("count_max")}
									isInvalid={errorFor("count_max") !== null}
									attachInput={inputAt("count_max")}
								/>
							</View>
							<FormError
								message={errorFor("count_min") ?? errorFor("count_max")}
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
					<View
						ref={fieldAt("threshold", "count_min", "window_days")}
						className="gap-1"
					>
						<View className="flex-row gap-2">
							{draft.session_measure === "adherence" ? (
								<NumberInput
									label="Pourcentage"
									value={texts.threshold}
									onChange={setText("threshold")}
									isInvalid={errorFor("threshold") !== null}
									attachInput={inputAt("threshold")}
								/>
							) : (
								<NumberInput
									label="Au moins"
									value={texts.count_min}
									onChange={setText("count_min")}
									isInvalid={errorFor("count_min") !== null}
									attachInput={inputAt("count_min")}
								/>
							)}
							<NumberInput
								label="Fenêtre (jours)"
								value={texts.window_days}
								onChange={setText("window_days")}
								placeholder={
									draft.session_measure === "adherence" ? "" : "Toute l’étape"
								}
								isInvalid={errorFor("window_days") !== null}
								attachInput={inputAt("window_days")}
							/>
						</View>
						<FormError
							message={
								errorFor("threshold") ??
								errorFor("count_min") ??
								errorFor("window_days")
							}
						/>
					</View>
				</View>
			)}

			{draft.kind === "performance" && (
				<View className="gap-3">
					<View ref={fieldAt("movement_id")} className="gap-2">
						{movement && !picking ? (
							<View className="flex-row items-center justify-between gap-2">
								<Text className="flex-1 text-base font-medium">
									{movement.name}
								</Text>
								<Button
									size="sm"
									variant="secondary"
									onPress={() => setPicking(true)}
								>
									<Button.Label>Changer</Button.Label>
								</Button>
							</View>
						) : (
							<MovementPicker
								movements={movements}
								selectedId={draft.movement_id}
								onPick={(picked) => {
									setDraft({ ...draft, movement_id: picked.id });
									setPicking(false);
								}}
							/>
						)}
						<FormError message={errorFor("movement_id")} />
					</View>
					<Choices
						options={METRICS}
						value={metric}
						onChange={(perf_metric) => setDraft({ ...draft, perf_metric })}
					/>
					<View
						ref={fieldAt("perf_sets", "perf_target", "perf_condition")}
						className="gap-1"
					>
						<View className="flex-row gap-2">
							<NumberInput
								label="Séries"
								value={texts.perf_sets}
								onChange={setText("perf_sets")}
								isInvalid={errorFor("perf_sets") !== null}
								attachInput={inputAt("perf_sets")}
							/>
							{metric === "duration" ? (
								<NumberInput
									label="Secondes chacune"
									value={texts.perf_duration_seconds}
									onChange={setText("perf_duration_seconds")}
									isInvalid={errorFor("perf_target") !== null}
									attachInput={inputAt("perf_target")}
								/>
							) : (
								<NumberInput
									label={
										metric === "weight"
											? "Répétitions (facultatif)"
											: "Répétitions chacune"
									}
									value={texts.perf_reps}
									onChange={setText("perf_reps")}
									isInvalid={
										errorFor(
											metric === "weight" ? "perf_condition" : "perf_target",
										) !== null
									}
									attachInput={inputAt(
										metric === "weight" ? "perf_condition" : "perf_target",
									)}
								/>
							)}
							<NumberInput
								label={
									metric === "weight" ? "Charge (kg)" : "À (kg, facultatif)"
								}
								value={texts.perf_weight}
								onChange={setText("perf_weight")}
								isInvalid={
									errorFor(
										metric === "weight" ? "perf_target" : "perf_condition",
									) !== null
								}
								attachInput={inputAt(
									metric === "weight" ? "perf_target" : "perf_condition",
								)}
							/>
						</View>
						<FormError
							message={
								errorFor("perf_sets") ??
								errorFor("perf_target") ??
								errorFor("perf_condition")
							}
						/>
					</View>
					<Choices
						options={[
							{ value: "any", label: "Toute séance" },
							{ value: "within", label: "Sans dépasser la tolérance" },
						]}
						value={draft.perf_within_tolerance ? "within" : "any"}
						onChange={(value) =>
							setDraft({ ...draft, perf_within_tolerance: value === "within" })
						}
					/>
					<View ref={fieldAt("window_days")} className="gap-1">
						<View className="flex-row">
							<NumberInput
								label="Fenêtre (jours)"
								value={texts.window_days}
								onChange={setText("window_days")}
								placeholder="Toute l’étape"
								isInvalid={errorFor("window_days") !== null}
								attachInput={inputAt("window_days")}
							/>
						</View>
						<FormError message={errorFor("window_days")} />
					</View>
				</View>
			)}

			{draft.kind === "episode" && (
				<Text className="text-sm text-muted">
					Un épisode se règle dans un fichier d’import (Réglages → Importer des
					données) : ici, tu peux changer son message et son action.
				</Text>
			)}

			{draft.kind === "min_days" && (
				<View ref={fieldAt("count_min")} className="gap-1">
					<View className="flex-row">
						<NumberInput
							label="Jours dans l’étape"
							value={texts.count_min}
							onChange={setText("count_min")}
							isInvalid={errorFor("count_min") !== null}
							attachInput={inputAt("count_min")}
						/>
					</View>
					<FormError message={errorFor("count_min")} />
				</View>
			)}

			{(draft.kind === "manual" || watch) && (
				<View ref={fieldAt("label")} className="gap-1">
					<Text className="text-xs text-muted">
						{draft.kind === "manual"
							? watch
								? "Repère à garder en tête"
								: "Ce que tu confirmeras"
							: "Message affiché quand la règle se déclenche"}
					</Text>
					<Input
						ref={inputAt("label")}
						isInvalid={errorFor("label") !== null}
						value={draft.label ?? ""}
						onChangeText={(label) => setDraft({ ...draft, label })}
						maxLength={LABEL_MAX}
						placeholder={
							draft.kind === "manual" ? "Point A vérifié" : "Message"
						}
					/>
					<FormError message={errorFor("label")} />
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

			{shown && !visible.has(shown.field) && (
				<FormError message={shown.message} />
			)}

			{preview && (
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
								movementName: movement?.name ?? null,
								excludeName:
									yesNo.find((item) => item.id === preview.exclude_indicator_id)
										?.name ?? null,
								ruleNames: props.ruleNames,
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
