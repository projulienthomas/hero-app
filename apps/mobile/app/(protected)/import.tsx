import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { TextArea } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import {
	ActivityIndicator,
	Keyboard,
	View,
	type ViewInstance,
} from "react-native";

import { Chip } from "@/components/chip";
import { FoldRow } from "@/components/fold";
import { useFormScroll } from "@/components/form-screen";
import { RadioRows } from "@/components/radio-rows";
import { Screen } from "@/components/screen";
import { StartPathway } from "@/components/start-pathway";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { fileEquipmentGaps } from "@/lib/equipment/import-check";
import { errorMessage } from "@/lib/errors";
import type { ConflictPolicy } from "@/lib/journal/csv-import";
import { dayKeyOf } from "@/lib/journal/dates";
import {
	errorText,
	parseImport,
	type ImportDocument,
	type ImportError,
} from "@/lib/pathway/import";
import { shortDay } from "@/lib/pathway/explain";
import {
	planImport,
	type ImportContext,
	type ImportFileStart,
	type ImportPlan,
	type ImportSummary,
} from "@/lib/pathway/import-plan";
import {
	FilePickerUnavailableError,
	JSON_TYPES,
	pickTextFile,
} from "@/lib/pick-text-file";
import { equipmentLabel } from "@/lib/movement-library";
import { useImportContext, useRunImport } from "@/lib/queries/import";
import { usePathways } from "@/lib/queries/pathways";
import { useProfile } from "@/lib/queries/profile";
import { useSetActiveProgram } from "@/lib/queries/programs";
import { useThemeColors } from "@/lib/theme";

// Errors shown at once: a file written by hand can have many, the first ones are the useful ones
const ERRORS_SHOWN = 30;
// Refused journal values shown at once
const REJECTED_SHOWN = 20;

// The wording of the journal CSV import, for the same rule
const POLICIES: { value: ConflictPolicy; label: string }[] = [
	{ value: "keep", label: "Garder ce qui est déjà noté" },
	{ value: "replace", label: "Remplacer" },
];

type Checked =
	| { source: string; errors: ImportError[] }
	| {
			source: string;
			plan: ImportPlan;
			// Kept to plan again when the choice for values noted differently changes
			document: ImportDocument;
			context: ImportContext;
	  };

const count = (n: number, singular: string, plural = `${singular}s`) =>
	`${n} ${n > 1 ? plural : singular}`;

const names = (list: string[]) =>
	list.length > 0 ? ` (${list.map((name) => `« ${name} »`).join(", ")})` : "";

// What the import brings, in one line: "1 programme · 22 séances · 21 exercices · 26 choses à noter"
function shortSummary(summary: ImportSummary): string {
	const { pathways, days, movements, indicators, journal, sessions } = summary;
	const parts: [number, string][] = [
		[
			pathways.created.length + pathways.updated.length,
			count(pathways.created.length + pathways.updated.length, "programme"),
		],
		[days.created, count(days.created, "séance à suivre", "séances à suivre")],
		[
			movements.created.length,
			count(movements.created.length, "exercice nouveau", "exercices nouveaux"),
		],
		[
			indicators.created.length,
			count(indicators.created.length, "chose à noter", "choses à noter"),
		],
		[
			journal.written,
			count(journal.written, "valeur de journal", "valeurs de journal"),
		],
		[
			sessions.created + sessions.completed,
			count(
				sessions.created + sessions.completed,
				"séance déjà faite",
				"séances déjà faites",
			),
		],
	];
	return parts
		.filter(([amount]) => amount > 0)
		.map(([, text]) => text)
		.join(" · ");
}

// The plan in detail, per kind: what is written, what is already there and left out
function summaryLines(summary: ImportSummary): string[] {
	const lines: string[] = [];
	const {
		indicators,
		movements,
		programs,
		days,
		pathways,
		journal,
		movementSettings,
		sessions,
	} = summary;
	if (indicators.created.length + indicators.existing.length > 0) {
		lines.push(
			`Indicateurs : ${indicators.created.length} à créer${names(indicators.created)}, ${indicators.existing.length} déjà présent${indicators.existing.length > 1 ? "s" : ""}.`,
		);
	}
	if (journal.written + journal.unchanged + journal.kept > 0) {
		lines.push(
			`Journal : ${count(journal.written, "valeur")} à écrire${journal.replaced > 0 ? `, dont ${journal.replaced} en remplacement` : ""}, ${count(journal.unchanged, "valeur")} déjà notée${journal.unchanged > 1 ? "s" : ""} de la même façon${journal.kept > 0 ? `, ${count(journal.kept, "valeur")} déjà notée${journal.kept > 1 ? "s" : ""} autrement, gardée${journal.kept > 1 ? "s" : ""}` : ""}.`,
		);
	}
	if (movements.created.length + movements.reused > 0) {
		lines.push(
			`Mouvements : ${movements.created.length} à créer${names(movements.created)}, ${movements.reused} déjà présent${movements.reused > 1 ? "s" : ""}.`,
		);
	}
	if (movementSettings.created + movementSettings.existing > 0) {
		lines.push(
			`Réglages de mouvements de la bibliothèque : ${movementSettings.created} à écrire, ${movementSettings.existing} déjà présent${movementSettings.existing > 1 ? "s" : ""}.`,
		);
	}
	if (programs.created.length + programs.existing.length > 0) {
		lines.push(
			`Groupes de séances : ${programs.created.length} à créer${names(programs.created)}, ${programs.existing.length} déjà présent${programs.existing.length > 1 ? "s" : ""}.`,
		);
	}
	if (days.created + days.cadences + days.slots > 0) {
		lines.push(
			`Jours : ${count(days.created, "jour")} à créer, ${count(days.slots, "jour")} dont les exercices sont écrits, ${count(days.cadences, "cadence")} à mettre à jour.`,
		);
	}
	if (pathways.created.length > 0) {
		lines.push(`Programmes suivis à créer${names(pathways.created)}.`);
	}
	if (pathways.updated.length > 0) {
		lines.push(
			`Programmes suivis à mettre à jour${names(pathways.updated)} : étapes rapprochées par leur nom, critères remplacés par ceux du fichier.`,
		);
	}
	if (pathways.unchanged.length > 0) {
		lines.push(`Programmes suivis déjà à jour${names(pathways.unchanged)}.`);
	}
	if (summary.transitions > 0) {
		lines.push(
			`Historique : ${count(summary.transitions, "passage")} à enregistrer.`,
		);
	}
	if ((summary.reminders ?? 0) > 0) {
		lines.push(
			`Rappels : ${count(summary.reminders ?? 0, "rappel")} à ajouter.`,
		);
	}
	if (summary.plans.created.length + summary.plans.existing.length > 0) {
		lines.push(
			`Plans : ${summary.plans.created.length} à créer${names(summary.plans.created)}, ${summary.plans.existing.length} déjà présent${summary.plans.existing.length > 1 ? "s" : ""}${summary.goals > 0 ? ` ; ${count(summary.goals, "objectif")} à ajouter` : ""}.`,
		);
	} else if (summary.goals > 0) {
		lines.push(`Objectifs : ${summary.goals} à ajouter.`);
	}
	if (summary.places) {
		lines.push(
			`Lieux : ${summary.places.created.length} à créer${names(summary.places.created)}, ${summary.places.existing.length} déjà présent${summary.places.existing.length > 1 ? "s" : ""}.`,
		);
	}
	if (sessions.created + sessions.completed + sessions.existing > 0) {
		lines.push(
			`Séances : ${sessions.created} à créer${sessions.completed > 0 ? `, ${sessions.completed} à compléter` : ""}${sessions.exercises > 0 ? ` (${count(sessions.exercises, "exercice")} avec leurs séries)` : ""}, ${sessions.existing} déjà présente${sessions.existing > 1 ? "s" : ""}.`,
		);
	}
	return lines;
}

// The exercises of the file's programs a place cannot do with its equipment (ADR-0013), with the
// program's alternatives that place allows, else library movements on the same muscle. Suggestions to
// look at in the program: nothing is replaced.
function EquipmentGaps(props: {
	document: ImportDocument;
	context: ImportContext;
}) {
	const gaps = fileEquipmentGaps(
		props.document,
		props.context.movements.map((movement) => ({
			...movement,
			equipment: movement.equipment ?? null,
			primary_muscles: movement.primary_muscles ?? [],
		})),
		props.context.places ?? [],
	);
	if (gaps.length === 0) return null;
	return (
		<View className="gap-2">
			<Text className="text-sm font-medium">Matériel</Text>
			{gaps.map((entry) => (
				<View key={entry.place} className="gap-1">
					<Text className="text-sm">
						{entry.place} : {count(entry.gaps.length, "exercice")} sans le
						matériel nécessaire
					</Text>
					{entry.gaps.map((gap, i) => (
						<Text key={`${gap.day}-${i}`} className="text-sm text-muted">
							{`· ${gap.movement} (${gap.day}, ${equipmentLabel(gap.equipment)}) : `}
							{gap.alternatives.length > 0
								? `alternative du programme possible ici : ${gap.alternatives.join(", ")}`
								: gap.suggestions.length > 0
									? `à remplacer par toi si tu veux, par exemple ${gap.suggestions.join(", ")} (même muscle)`
									: "aucune alternative possible ici"}
						</Text>
					))}
				</View>
			))}
			<Text className="text-xs text-muted">
				Rien n’est remplacé : ajoute une alternative dans le programme si tu le
				souhaites.
			</Text>
		</View>
	);
}

// The file says a pathway has already started: whether to carry on from there. Never the default, so
// an import on its own starts nothing.
const HISTORY_CHOICES = [
	{ value: "leave", label: "Pas encore, je commencerai moi-même" },
	{ value: "apply", label: "Oui, reprendre là où le fichier s’est arrêté" },
] as const;

type HistoryChoice = (typeof HISTORY_CHOICES)[number]["value"];

function StartChoice(props: {
	starts: ImportFileStart[];
	value: HistoryChoice;
	onChange: (value: HistoryChoice) => void;
}) {
	return (
		<View className="gap-2">
			<Text className="font-semibold">
				{props.starts.length > 1
					? "Ces programmes ont-ils déjà commencé ?"
					: "Ce programme a-t-il déjà commencé ?"}
			</Text>
			{props.starts.map((start) => (
				<Text key={start.name} className="text-sm text-muted">
					{`Dans le fichier, « ${start.name} » commence le ${shortDay(start.startedOn)}${start.stageName ? ` et en est à « ${start.stageName} »` : " et est terminé"}.`}
				</Text>
			))}
			<RadioRows
				choices={HISTORY_CHOICES}
				value={props.value}
				onChange={props.onChange}
			/>
		</View>
	);
}

// The end of an import: the card that starts each pathway it brought, then, folded, the programs of
// sessions that can be made active. Nothing is made active or started without a tap.
function FollowUp(props: { plan: ImportPlan }) {
	const router = useRouter();
	const profile = useProfile();
	const pathways = usePathways();
	const setActiveProgram = useSetActiveProgram();
	const [failure, setFailure] = useState<string | null>(null);
	const activeId = profile.data?.active_program_id ?? null;
	const { programs } = props.plan.followUp;
	const toStart = props.plan.followUp.pathways.flatMap(
		(item) => pathways.data?.find((pathway) => pathway.id === item.id) ?? [],
	);

	const activate = (programId: string) => {
		const profileId = profile.data?.id;
		if (!profileId) return;
		setFailure(null);
		setActiveProgram.mutate(
			{ profileId, programId },
			{
				onError: (error) =>
					setFailure(
						errorMessage(error, "Impossible de changer de programme actif."),
					),
			},
		);
	};

	return (
		<>
			{toStart.map((pathway) => (
				<StartPathway
					key={pathway.id}
					pathway={pathway}
					today={dayKeyOf(new Date())}
					// Several to start: the user stays here for the next one
					onStarted={
						toStart.length === 1 ? () => router.dismissTo("/") : undefined
					}
				/>
			))}
			<Button variant="secondary" onPress={() => router.dismissTo("/")}>
				<Button.Label>
					{toStart.length > 0 ? "Plus tard" : "Voir ma journée"}
				</Button.Label>
			</Button>
			{programs.length > 0 && (
				<View className="overflow-hidden rounded-card bg-surface">
					<FoldRow
						isFirst
						title="Séances sans jour fixe"
						detail="Choisir le groupe proposé sur l’accueil"
					>
						<View className="gap-3">
							{programs.map((program) => (
								<View
									key={program.id}
									className="flex-row items-center justify-between gap-3"
								>
									<Text className="flex-1 text-base">{program.name}</Text>
									{program.id === activeId ? (
										<Text className="text-sm text-muted">Choisi</Text>
									) : (
										<Button
											size="sm"
											variant="secondary"
											onPress={() => activate(program.id)}
											isDisabled={setActiveProgram.isPending || !profile.data}
											accessibilityLabel={`Choisir ${program.name}`}
										>
											<Button.Label>Choisir</Button.Label>
										</Button>
									)}
								</View>
							))}
							{failure && (
								<Text className="text-sm text-danger" accessibilityRole="alert">
									{failure}
								</Text>
							)}
						</View>
					</FoldRow>
				</View>
			)}
		</>
	);
}

// Import of a pathway file (docs/IMPORT.md): a JSON chosen in Files or pasted, checked, shown as a
// plan, then written step by step. The same file imported again writes nothing new.
export default function Import() {
	const themeColors = useThemeColors();
	const importContext = useImportContext();
	const runImport = useRunImport();
	const formScroll = useFormScroll();
	const [pasted, setPasted] = useState("");
	const [checked, setChecked] = useState<Checked | null>(null);
	const [policy, setPolicy] = useState<ConflictPolicy>("keep");
	const [history, setHistory] = useState<HistoryChoice>("leave");
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState<{
		done: number;
		total: number;
		label: string;
	} | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	// The plan written to the end, kept for what it offers to follow
	const [finished, setFinished] = useState<ImportPlan | null>(null);
	const checkButtonRef = useRef<ViewInstance>(null);

	// The keyboard brings the text field above it, not the button under the field: scroll a little
	// further when the button is hidden, so the pasted text is checked without closing the keyboard
	const revealCheckButton = () => {
		const button = checkButtonRef.current;
		const scrollView = formScroll.scrollRef.current;
		const keyboard = Keyboard.metrics();
		if (!button || !scrollView || !keyboard) return;
		button.measureInWindow((_x, y, _width, height) => {
			if (y + height + 16 <= keyboard.screenY) return;
			// The scroll view's top in the window, so the button ends 16 pt above the keyboard
			scrollView.measureInWindow((_left, top) =>
				scrollView.scrollResponderScrollNativeHandleToKeyboard(
					button,
					top + 16,
					true,
				),
			);
		});
	};

	const planWith = (
		document: ImportDocument,
		context: ImportContext,
		choices: { policy: ConflictPolicy; history: HistoryChoice },
	) =>
		planImport(document, context, {
			today: dayKeyOf(new Date()),
			now: new Date().toISOString(),
			newId: randomUUID,
			...choices,
		});

	// Values noted differently kept or replaced, a start carried on or not: the plan follows
	const choose = (changes: {
		policy?: ConflictPolicy;
		history?: HistoryChoice;
	}) => {
		const choices = { policy, history, ...changes };
		setPolicy(choices.policy);
		setHistory(choices.history);
		if (!checked || !("plan" in checked)) return;
		const plan = planWith(checked.document, checked.context, choices);
		if (plan.ok) setChecked({ ...checked, plan });
	};

	const check = async (text: string, source: string) => {
		setFailure(null);
		setFinished(null);
		setChecked(null);
		const parsed = parseImport(text);
		if (!parsed.ok) {
			setChecked({ source, errors: parsed.errors });
			return;
		}
		setBusy(true);
		try {
			const context = await importContext.mutateAsync();
			setPolicy("keep");
			setHistory("leave");
			const plan = planWith(parsed.document, context, {
				policy: "keep",
				history: "leave",
			});
			setChecked(
				plan.ok
					? { source, plan, document: parsed.document, context }
					: { source, errors: plan.errors },
			);
		} catch (error) {
			setFailure(errorMessage(error, "Impossible de lire ton compte."));
		} finally {
			setBusy(false);
		}
	};

	const pick = async () => {
		setFailure(null);
		try {
			const file = await pickTextFile(JSON_TYPES);
			if (file && /\.csv$/i.test(file.name)) {
				setFailure(
					`« ${file.name} » est un CSV : importe-le depuis Réglages, Importer un journal.`,
				);
				return;
			}
			if (file) await check(file.text, `le fichier « ${file.name} »`);
		} catch (error) {
			setFailure(
				error instanceof FilePickerUnavailableError
					? "Le choix d’un fichier n’est pas disponible dans cette version de l’app. Mets-la à jour, ou colle le texte du fichier ci-dessous."
					: errorMessage(error, "Impossible de lire ce fichier."),
			);
		}
	};

	const run = async () => {
		if (!checked || !("plan" in checked) || busy) return;
		setBusy(true);
		setFailure(null);
		// The step being written when a failure stops the run
		let current = "";
		try {
			await runImport.mutateAsync({
				steps: checked.plan.steps,
				onProgress: (stepDone, total, label) => {
					current = label;
					setProgress({ done: stepDone, total, label });
				},
			});
			setFinished(checked.plan);
			setChecked(null);
			setPasted("");
		} catch (error) {
			setFailure(
				`${errorMessage(error, `Import interrompu${current ? ` à « ${current} »` : ""}.`)} Ce qui précède est enregistré : importe le même fichier pour compléter.`,
			);
			setChecked(null);
		} finally {
			setBusy(false);
			setProgress(null);
		}
	};

	const plan = checked && "plan" in checked ? checked.plan : null;
	const errors = checked && "errors" in checked ? checked.errors : null;

	useEffect(() => {
		const subscription = Keyboard.addListener(
			"keyboardDidShow",
			revealCheckButton,
		);
		return () => subscription.remove();
	}, []);

	return (
		<Screen form={formScroll} contentContainerClassName="gap-4">
			{!finished && !plan && (
				<>
					<Text className="text-muted">
						Ton programme, ou un export complet de l’app. Rien ne commence tout
						seul, et ce qui est déjà dans ton compte est gardé.
					</Text>
					<Button onPress={pick} isDisabled={busy}>
						<Button.Label>Choisir un fichier</Button.Label>
					</Button>
					<View className="overflow-hidden rounded-card bg-surface">
						<FoldRow isFirst title="Coller le texte du fichier">
							<View className="gap-3">
								<TextArea
									value={pasted}
									onChangeText={setPasted}
									placeholder='{ "format": "hero-app.pathway", … }'
									autoCapitalize="none"
									autoCorrect={false}
									// A long file scrolls inside the field, and the button stays near it
									className="max-h-48 min-h-[120px] font-mono text-xs"
									onContentSizeChange={revealCheckButton}
								/>
								<View ref={checkButtonRef}>
									<Button
										variant="secondary"
										onPress={() => {
											Keyboard.dismiss();
											check(pasted, "le texte collé");
										}}
										isDisabled={busy || pasted.trim() === ""}
									>
										<Button.Label>Vérifier le texte</Button.Label>
									</Button>
								</View>
							</View>
						</FoldRow>
					</View>
				</>
			)}

			{busy && (
				<View className="flex-row items-center justify-center gap-3">
					<ActivityIndicator size="small" color={themeColors.foreground} />
					<Text className="text-sm text-muted">
						{progress
							? `Import en cours · ${Math.round((100 * progress.done) / progress.total)} %`
							: "Lecture du fichier"}
					</Text>
				</View>
			)}

			{errors && checked && (
				<View className="gap-2 rounded-card border border-danger p-4">
					<Text className="font-semibold text-danger">
						{count(errors.length, "problème")} dans {checked.source} : rien
						n’est importé.
					</Text>
					{errors.slice(0, ERRORS_SHOWN).map((error, i) => (
						<Text key={i} className="text-sm">
							{errorText(error)}
						</Text>
					))}
					{errors.length > ERRORS_SHOWN && (
						<Text className="text-sm text-muted">
							Et {errors.length - ERRORS_SHOWN} autres.
						</Text>
					)}
				</View>
			)}

			{plan && checked && (
				<View className="gap-4 rounded-card bg-surface p-4">
					<View className="gap-1">
						<Text className="text-xl font-semibold" accessibilityRole="header">
							{plan.summary.pathways.created.length === 1
								? plan.summary.pathways.created[0]
								: plan.steps.length > 0
									? "Prêt à importer"
									: "Rien à importer"}
						</Text>
						<Text className="text-sm text-muted">
							{shortSummary(plan.summary)}
						</Text>
					</View>
					{plan.warnings.map((warning) => (
						<Text key={warning} className="text-sm text-muted">
							{warning}
						</Text>
					))}
					{plan.summary.journal.rejected.length > 0 && (
						<View className="gap-1">
							<Text className="text-sm font-medium text-danger">
								Journal :{" "}
								{count(
									plan.summary.journal.rejected.length,
									"valeur refusée",
									"valeurs refusées",
								)}{" "}
								(non écrite
								{plan.summary.journal.rejected.length > 1 ? "s" : ""}) :
							</Text>
							{plan.summary.journal.rejected
								.slice(0, REJECTED_SHOWN)
								.map((rejection, i) => (
									<Text key={i} className="text-xs">
										{rejection.date}, {rejection.indicator} « {rejection.value}{" "}
										» : {rejection.reason}
									</Text>
								))}
							{plan.summary.journal.rejected.length > REJECTED_SHOWN && (
								<Text className="text-xs text-muted">
									Et {plan.summary.journal.rejected.length - REJECTED_SHOWN}{" "}
									autres.
								</Text>
							)}
						</View>
					)}
					{plan.summary.journal.conflicts > 0 && (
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
										onPress={() => choose({ policy: option.value })}
									/>
								))}
							</View>
						</View>
					)}
					{plan.fileStarts.length > 0 && (
						<StartChoice
							starts={plan.fileStarts}
							value={history}
							onChange={(value) => choose({ history: value })}
						/>
					)}
					{plan.steps.length === 0 ? (
						<Text className="font-medium">
							{plan.summary.journal.kept > 0
								? "Rien à importer : le reste est déjà dans ton compte, et ce qui y est noté autrement est gardé."
								: "Rien à importer : tout est déjà dans ton compte."}
						</Text>
					) : (
						<Button onPress={run} isDisabled={busy}>
							<Button.Label>Importer</Button.Label>
						</Button>
					)}
				</View>
			)}
			{plan && checked && "document" in checked && !busy && (
				<>
					<View className="overflow-hidden rounded-card bg-surface">
						<FoldRow
							isFirst
							title="Le détail"
							detail={`D’après ${checked.source}`}
						>
							<View className="gap-3">
								{summaryLines(plan.summary).map((line) => (
									<Text key={line} className="text-sm">
										{line}
									</Text>
								))}
								<EquipmentGaps
									document={checked.document}
									context={checked.context}
								/>
							</View>
						</FoldRow>
					</View>
					<Button variant="ghost" onPress={() => setChecked(null)}>
						<Button.Label>Choisir un autre fichier</Button.Label>
					</Button>
				</>
			)}

			{failure && (
				<Text className="text-center text-danger" accessibilityRole="alert">
					{failure}
				</Text>
			)}

			{finished && (
				<>
					<Text className="text-center text-muted">Import terminé.</Text>
					<FollowUp plan={finished} />
				</>
			)}
		</Screen>
	);
}
