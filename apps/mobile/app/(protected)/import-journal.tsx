import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { Button, Input, TextArea } from "heroui-native";
import { FileSpreadsheet } from "lucide-react-native";
import { useState } from "react";
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Platform,
	ScrollView,
	View,
} from "react-native";

import { Chip } from "@/components/chip";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import {
	columnValues,
	findDateColumn,
	inferColumn,
	newIndicatorFor,
	newIndicatorProblem,
	parseCsv,
	planCsvImport,
	proposeColumns,
	withKind,
	type ColumnChoice,
	type ConflictPolicy,
	type CsvTable,
} from "@/lib/journal/csv-import";
import { dayKeyOf } from "@/lib/journal/dates";
import {
	KIND_LABELS,
	NAME_MAX_LENGTH,
	type Indicator,
	type IndicatorCadence,
	type IndicatorKind,
} from "@/lib/journal/indicators";
import type { Entry } from "@/lib/journal/values";
import {
	CSV_TYPES,
	FilePickerUnavailableError,
	pickTextFile,
} from "@/lib/pick-text-file";
import { useJournalForImport, useRunJournalImport } from "@/lib/queries/import";
import { useThemeColors } from "@/lib/theme";

const KINDS: IndicatorKind[] = ["scale", "number", "yes_no", "choice"];
const CADENCES: { value: IndicatorCadence; label: string }[] = [
	{ value: "daily", label: "Chaque jour" },
	{ value: "weekly", label: "Chaque semaine" },
];
const POLICIES: { value: ConflictPolicy; label: string }[] = [
	{ value: "keep", label: "Garder ce qui est déjà noté" },
	{ value: "replace", label: "Remplacer" },
];
// Refused values shown at once
const REJECTED_SHOWN = 20;

type Loaded = {
	source: string;
	table: CsvTable;
	dateColumn: number;
	indicators: Indicator[];
	entries: Entry[];
};

const plural = (n: number, singular: string, pluralForm = `${singular}s`) =>
	`${n} ${n > 1 ? pluralForm : singular}`;

// One column of the file: matched to an indicator, a new one, or ignored
function ColumnCard(props: {
	name: string;
	values: string[];
	days: (string | null)[];
	choice: ColumnChoice;
	indicators: Indicator[];
	problem: string | null;
	nextPosition: number;
	onChange: (choice: ColumnChoice) => void;
}) {
	const sample = props.values.filter((value) => value.trim() !== "");
	const created =
		props.choice.action === "create" ? props.choice.indicator : null;
	// The whole list of indicators only on demand: a file has many columns
	const [listOpen, setListOpen] = useState(false);
	const matchedId =
		props.choice.action === "existing" ? props.choice.indicatorId : null;
	const listed = listOpen
		? props.indicators
		: props.indicators.filter((indicator) => indicator.id === matchedId);

	const create = () => {
		const guess = inferColumn(props.values, props.days) ?? {
			kind: "number" as const,
			min_value: null,
			max_value: null,
			choices: [],
			cadence: "daily" as const,
		};
		props.onChange({
			action: "create",
			indicator: newIndicatorFor(
				randomUUID(),
				props.name || "Nouvel indicateur",
				guess,
				props.nextPosition,
			),
		});
	};

	return (
		<View className="gap-2 rounded-xl border border-border bg-surface p-4">
			<Text className="font-semibold">{props.name || "Colonne sans nom"}</Text>
			<Text className="text-xs text-muted" numberOfLines={1}>
				{sample.length === 0
					? "Aucune valeur"
					: `${plural(sample.length, "valeur")} : ${sample.slice(0, 4).join(" · ")}`}
			</Text>
			<View className="flex-row flex-wrap gap-2">
				<Chip
					label="Ignorer"
					isSelected={props.choice.action === "ignore"}
					onPress={() => props.onChange({ action: "ignore" })}
				/>
				<Chip
					label="Créer un indicateur"
					isSelected={props.choice.action === "create"}
					onPress={create}
				/>
				{listed.map((indicator) => (
					<Chip
						key={indicator.id}
						label={indicator.name}
						tone="accent"
						isSelected={indicator.id === matchedId}
						onPress={() => {
							props.onChange({ action: "existing", indicatorId: indicator.id });
							setListOpen(false);
						}}
					/>
				))}
				{!listOpen && props.indicators.length > listed.length && (
					<Chip
						label={matchedId ? "Changer" : "Choisir un indicateur"}
						isSelected={false}
						onPress={() => setListOpen(true)}
					/>
				)}
			</View>
			{created && (
				<View className="gap-2">
					<Input
						variant="secondary"
						value={created.name}
						onChangeText={(name) =>
							props.onChange({
								action: "create",
								indicator: { ...created, name },
							})
						}
						maxLength={NAME_MAX_LENGTH}
						placeholder="Nom de l’indicateur"
					/>
					<View className="flex-row flex-wrap gap-2">
						{KINDS.map((kind) => (
							<Chip
								key={kind}
								label={KIND_LABELS[kind]}
								isSelected={created.kind === kind}
								onPress={() =>
									props.onChange({
										action: "create",
										indicator: withKind(created, kind, props.values),
									})
								}
							/>
						))}
					</View>
					<View className="flex-row flex-wrap gap-2">
						{CADENCES.map((cadence) => (
							<Chip
								key={cadence.value}
								label={cadence.label}
								isSelected={created.cadence === cadence.value}
								onPress={() =>
									props.onChange({
										action: "create",
										indicator: { ...created, cadence: cadence.value },
									})
								}
							/>
						))}
					</View>
					{created.kind === "scale" && (
						<Text className="text-xs text-muted">
							Note de 0 à 10 : les bornes se changent ensuite dans l’indicateur.
						</Text>
					)}
					{created.kind === "choice" && (
						<Text className="text-xs text-muted">
							Choix : {created.choices.join(" · ")}
						</Text>
					)}
				</View>
			)}
			{props.problem && (
				<Text className="text-sm text-danger">{props.problem}</Text>
			)}
		</View>
	);
}

// Import of a journal history from a CSV (one line per day, a `date` column, one column per
// indicator): each column matched to an indicator, created or ignored, every value checked before
// anything is written. The app's own CSV export reads back without any difference.
export default function ImportJournal() {
	const router = useRouter();
	const themeColors = useThemeColors();
	const journal = useJournalForImport();
	const runImport = useRunJournalImport();
	const [pasted, setPasted] = useState("");
	const [loaded, setLoaded] = useState<Loaded | null>(null);
	const [columns, setColumns] = useState<ColumnChoice[]>([]);
	const [policy, setPolicy] = useState<ConflictPolicy>("keep");
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [done, setDone] = useState<string | null>(null);

	const load = async (text: string, source: string) => {
		setFailure(null);
		setDone(null);
		setLoaded(null);
		const table = parseCsv(text);
		const dateColumn = findDateColumn(table);
		if (table.header.length < 2 || table.rows.length === 0) {
			setFailure(
				"Ce texte n’a pas de lignes à importer : une ligne d’en-tête puis une ligne par jour.",
			);
			return;
		}
		if (dateColumn === null) {
			setFailure(
				"Aucune colonne de dates : nomme-la « date », avec des jours écrits AAAA-MM-JJ ou JJ/MM/AAAA.",
			);
			return;
		}
		setBusy(true);
		try {
			const rows = await journal.mutateAsync();
			setColumns(
				proposeColumns(table, dateColumn, rows.indicators, randomUUID),
			);
			setLoaded({ source, table, dateColumn, ...rows });
		} catch (error) {
			setFailure(errorMessage(error, "Impossible de lire ton journal."));
		} finally {
			setBusy(false);
		}
	};

	const pick = async () => {
		setFailure(null);
		try {
			const file = await pickTextFile(CSV_TYPES);
			if (file) await load(file.text, `le fichier « ${file.name} »`);
		} catch (error) {
			setFailure(
				error instanceof FilePickerUnavailableError
					? "Le choix d’un fichier n’est pas disponible dans cette version de l’app. Mets-la à jour, ou colle le texte du fichier ci-dessous."
					: errorMessage(error, "Impossible de lire ce fichier."),
			);
		}
	};

	const plan = loaded
		? planCsvImport({
				table: loaded.table,
				dateColumn: loaded.dateColumn,
				columns,
				indicators: loaded.indicators,
				entries: loaded.entries,
				policy,
				today: dayKeyOf(new Date()),
			})
		: null;

	// A new indicator's name must be free among the existing ones and the other new ones
	const problemOf = (column: number): string | null => {
		const choice = columns[column];
		if (!loaded || choice?.action !== "create") return null;
		const taken = [
			...loaded.indicators.map((i) => i.name),
			...columns.flatMap((other, i) =>
				other.action === "create" && i !== column ? [other.indicator.name] : [],
			),
		];
		return newIndicatorProblem(choice.indicator, taken);
	};
	const hasProblem = columns.some((_, column) => problemOf(column) !== null);
	const nextPosition =
		Math.max(
			0,
			...(loaded?.indicators ?? []).map((i) => i.position),
			...columns.flatMap((c) =>
				c.action === "create" ? [c.indicator.position] : [],
			),
		) + 1;

	const run = async () => {
		if (!plan || busy) return;
		setBusy(true);
		setFailure(null);
		try {
			await runImport.mutateAsync({
				created: plan.created.map((indicator) => ({
					...indicator,
					name: indicator.name.trim(),
				})),
				writes: plan.writes,
				onProgress: (stepDone, total) =>
					setProgress(total > 0 ? `${stepDone} sur ${total}` : null),
			});
			setDone(
				`${plural(plan.writes.length, "valeur écrite", "valeurs écrites")}${plan.created.length > 0 ? `, ${plural(plan.created.length, "indicateur créé", "indicateurs créés")}` : ""}.`,
			);
			setLoaded(null);
			setPasted("");
		} catch (error) {
			setFailure(
				`${errorMessage(error, "Import interrompu.")} Les lots déjà écrits sont enregistrés : importe le même fichier pour compléter.`,
			);
			setLoaded(null);
		} finally {
			setBusy(false);
			setProgress(null);
		}
	};

	return (
		<KeyboardAvoidingView
			className="flex-1 bg-background"
			behavior={Platform.OS === "ios" ? "padding" : undefined}
			keyboardVerticalOffset={100}
		>
			<ScrollView
				className="flex-1"
				contentContainerClassName="gap-4 p-4 pb-32"
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
			>
				<Text className="text-muted">
					Importe l’historique d’un journal tenu ailleurs : un CSV avec une
					colonne « date » (AAAA-MM-JJ ou JJ/MM/AAAA) et une colonne par
					indicateur, séparées par des points-virgules ou des virgules. Une case
					vide n’efface rien.
				</Text>

				<View className="gap-3 rounded-xl border border-border bg-surface p-4">
					<View className="flex-row items-center gap-3">
						<FileSpreadsheet
							size={28}
							strokeWidth={1.3}
							color={themeColors.foreground}
						/>
						<Text className="flex-1 text-lg font-semibold">
							Choisir un fichier
						</Text>
					</View>
					<Button onPress={pick} isDisabled={busy}>
						<Button.Label>Choisir un fichier CSV</Button.Label>
					</Button>
					<Text className="text-sm text-muted">Ou colle son texte :</Text>
					<TextArea
						value={pasted}
						onChangeText={setPasted}
						placeholder="date;Indicateur A;Indicateur B"
						autoCapitalize="none"
						autoCorrect={false}
						className="min-h-[120px] font-mono text-xs"
					/>
					<Button
						variant="secondary"
						onPress={() => load(pasted, "le texte collé")}
						isDisabled={busy || pasted.trim() === ""}
					>
						<Button.Label>Lire le texte</Button.Label>
					</Button>
				</View>

				{busy && (
					<View className="flex-row items-center justify-center gap-3">
						<ActivityIndicator size="small" color={themeColors.foreground} />
						{progress && <Text className="text-sm text-muted">{progress}</Text>}
					</View>
				)}

				{loaded && plan && (
					<>
						<Text className="text-sm text-muted">
							{plural(loaded.table.rows.length, "ligne")} dans {loaded.source},
							dates dans la colonne « {loaded.table.header[loaded.dateColumn]}{" "}
							».
						</Text>
						{loaded.table.header.map((name, column) =>
							column === loaded.dateColumn ? null : (
								<ColumnCard
									key={column}
									name={name}
									{...columnValues(loaded.table, loaded.dateColumn, column)}
									choice={columns[column] ?? { action: "ignore" }}
									indicators={loaded.indicators}
									problem={problemOf(column)}
									nextPosition={nextPosition}
									onChange={(choice) =>
										setColumns(
											loaded.table.header.map((_, i) =>
												i === column
													? choice
													: (columns[i] ?? { action: "ignore" }),
											),
										)
									}
								/>
							),
						)}

						<View className="gap-2">
							<Text className="font-semibold">
								Si une valeur est déjà notée autrement
							</Text>
							<View className="flex-row flex-wrap gap-2">
								{POLICIES.map((option) => (
									<Chip
										key={option.value}
										label={option.label}
										isSelected={policy === option.value}
										onPress={() => setPolicy(option.value)}
									/>
								))}
							</View>
						</View>

						<View className="gap-2 rounded-xl border border-border bg-surface p-4">
							<Text className="text-lg font-semibold">Avant d’écrire</Text>
							{plan.created.length > 0 && (
								<Text className="text-sm">
									{plural(plan.created.length, "indicateur")} à créer.
								</Text>
							)}
							<Text className="text-sm">
								{plural(plan.writes.length, "valeur")} à écrire
								{plan.replaced > 0
									? `, dont ${plan.replaced} en remplacement`
									: ""}
								.
							</Text>
							{plan.unchanged > 0 && (
								<Text className="text-sm text-muted">
									{plural(plan.unchanged, "valeur")} déjà notée
									{plan.unchanged > 1 ? "s" : ""} de la même façon.
								</Text>
							)}
							{plan.kept > 0 && (
								<Text className="text-sm text-muted">
									{plural(plan.kept, "valeur")} déjà notée
									{plan.kept > 1 ? "s" : ""} autrement, gardée
									{plan.kept > 1 ? "s" : ""}.
								</Text>
							)}
							{plan.rejected.length > 0 && (
								<View className="gap-1">
									<Text className="text-sm font-medium text-danger">
										{plural(
											plan.rejected.length,
											"valeur refusée",
											"valeurs refusées",
										)}{" "}
										(non écrite{plan.rejected.length > 1 ? "s" : ""}) :
									</Text>
									{plan.rejected
										.slice(0, REJECTED_SHOWN)
										.map((rejection, i) => (
											<Text key={i} className="text-xs">
												Ligne {rejection.line}, {rejection.column} «{" "}
												{rejection.value} » : {rejection.reason}
											</Text>
										))}
									{plan.rejected.length > REJECTED_SHOWN && (
										<Text className="text-xs text-muted">
											Et {plan.rejected.length - REJECTED_SHOWN} autres.
										</Text>
									)}
								</View>
							)}
							<Button
								onPress={run}
								isDisabled={
									busy ||
									hasProblem ||
									(plan.writes.length === 0 && plan.created.length === 0)
								}
							>
								<Button.Label>Importer</Button.Label>
							</Button>
						</View>
					</>
				)}

				{failure && (
					<Text className="text-center text-danger" accessibilityRole="alert">
						{failure}
					</Text>
				)}

				{done && (
					<View className="gap-3 rounded-xl border border-border bg-surface p-4">
						<Text className="font-semibold">Import terminé : {done}</Text>
						<Button variant="secondary" onPress={() => router.push("/journal")}>
							<Button.Label>Ouvrir le journal</Button.Label>
						</Button>
					</View>
				)}
			</ScrollView>
		</KeyboardAvoidingView>
	);
}
