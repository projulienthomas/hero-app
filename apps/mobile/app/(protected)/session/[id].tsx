import { set as setDate } from "date-fns";
import {
	Redirect,
	useLocalSearchParams,
	useNavigation,
	useRouter,
} from "expo-router";
import { Fragment, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, View } from "react-native";

import { ListGroup, Separator } from "heroui-native";
import { Screen } from "@/components/screen";
import {
	SessionExerciseRow,
	SlotMovementSheet,
} from "@/components/session-exercise-card";
import { SessionFields } from "@/components/session-fields";
import { SessionHeader } from "@/components/session-header";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { bodyWeightProblem, parseSetNumber } from "@/lib/logged-sets";
import { dateOfDayKey, dayKeyOf } from "@/lib/journal/dates";
import { useProgram } from "@/lib/queries/programs";
import {
	useDeleteSession,
	usePreviousSession,
	useSession,
	useUpdateSession,
} from "@/lib/queries/sessions";
import type { Session } from "@/lib/queries/types";
import { celebrateSession } from "@/lib/session/celebrate";
import { hasWork, type SessionDraft } from "@/lib/session/draft";
import { getDraft, loadDraft } from "@/lib/session/draft-storage";
import {
	primaryAction,
	progressText,
	sessionList,
	type SessionRow,
} from "@/lib/session/session-list";
import { dropDraft } from "@/lib/session/session-sync";
import { useFinishSession } from "@/lib/session/use-finish-session";
import { useThemeColors } from "@/lib/theme";
import { CheckCircleIcon, PlayIcon, PlusIcon } from "lucide-react-native";
import { createTapGuard } from "@/lib/tap-guard";
import { trophyTitle } from "@/lib/trophies";

type FormState = {
	body_weight: string;
	comment: string;
	date_session: string;
};

const EMPTY_FORM: FormState = {
	body_weight: "",
	comment: "",
	date_session: "",
};

function formFromSession(session: Session): FormState {
	return {
		// Shown with a comma, as it is typed
		body_weight: String(session.body_weight || "").replace(".", ","),
		comment: session.comment ?? "",
		date_session: session.date_session,
	};
}

// The loaded session's fields, except those being edited: what is typed is kept
function mergeLoaded(
	loaded: FormState,
	current: FormState,
	saved: FormState,
): FormState {
	return {
		body_weight:
			current.body_weight !== saved.body_weight
				? current.body_weight
				: loaded.body_weight,
		comment:
			current.comment !== saved.comment ? current.comment : loaded.comment,
		date_session:
			current.date_session !== saved.date_session
				? current.date_session
				: loaded.date_session,
	};
}

export default function SessionDetail() {
	const params = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const navigation = useNavigation();
	const themeColors = useThemeColors();

	// Opened from a list: its header shows at once, the rest when the session arrives
	const sessionQuery = useSession(params.id, { preview: true });
	const previousSessionQuery = usePreviousSession(params.id);
	const programQuery = useProgram(
		sessionQuery.data?.program_day?.program_id ?? null,
	);
	const updateSession = useUpdateSession();
	const deleteSession = useDeleteSession();
	const finishing = useFinishSession();

	const session = sessionQuery.data ?? null;
	const isPreview = sessionQuery.isPlaceholderData;
	const lastSession = previousSessionQuery.data ?? null;
	// The session's day in its own program, active or not (null for a free session)
	const day =
		programQuery.data?.program_days.find(
			(d) => d.id === sessionQuery.data?.program_day_id,
		) ?? null;
	const isDeleting = deleteSession.isPending;
	const [isCompleting, setIsCompleting] = useState(false);
	const [refreshing, setRefreshing] = useState(false);
	// The guided session's draft of this session: its sets stay on the phone until each exercise is
	// sent (ADR-0002), read again whenever the screen comes back
	const [draft, setDraft] = useState<SessionDraft | null>(null);
	// The slot with alternatives about to be logged by hand: which movement was done
	const [choosingSlotId, setChoosingSlotId] = useState<string | null>(null);
	// Why the body weight typed is not saved, once its field is left
	const [bodyWeightError, setBodyWeightError] = useState<string | null>(null);
	const [formState, setFormState] = useState<FormState>(EMPTY_FORM);
	const [originalFormState, setOriginalFormState] =
		useState<FormState>(EMPTY_FORM);
	// Held from the tap on « Terminer » until the finish is cancelled, refused or done: a double tap
	// stacks no second alert and finishes nothing twice (tap-guard.ts)
	const completeGuard = useRef(createTapGuard()).current;

	// Sync the form with the loaded session (also after each save that changed it), never with the
	// preview from a list; a field being edited keeps what is typed
	const [syncedFrom, setSyncedFrom] = useState<typeof session>(null);
	if (session && !isPreview && session !== syncedFrom) {
		setSyncedFrom(session);
		const loaded = formFromSession(session);
		setFormState(mergeLoaded(loaded, formState, originalFormState));
		setOriginalFormState(loaded);
	}

	const onRefresh = async () => {
		setRefreshing(true);
		await sessionQuery.refetch();
		setRefreshing(false);
	};

	// Back to the screen the session was opened from; the home screen when there is none
	const leave = () => {
		if (router.canGoBack()) router.back();
		else router.dismissTo("/(protected)/(tabs)/(home)");
	};

	// Persists only the given fields; resolves false (and alerts) on failure
	const saveFields = async (
		fields: Partial<FormState> & { is_done?: boolean },
	) => {
		if (!session) return false;
		const { is_done, ...formFields } = fields;
		try {
			await updateSession.mutateAsync({
				id: session.id,
				changes: {
					...(formFields.body_weight !== undefined
						? { body_weight: parseSetNumber(formFields.body_weight) || 0 }
						: {}),
					...(formFields.comment !== undefined
						? { comment: formFields.comment }
						: {}),
					...(formFields.date_session !== undefined
						? { date_session: formFields.date_session }
						: {}),
					...(is_done !== undefined ? { is_done } : {}),
				},
			});
			setOriginalFormState((prev) => ({ ...prev, ...formFields }));
			return true;
		} catch (error) {
			Alert.alert(
				"Erreur",
				errorMessage(error, "Impossible d’enregistrer la séance. Réessaie."),
			);
			return false;
		}
	};

	// Saved as soon as it is picked: the day changes, the time of day stays. Back to the saved day
	// when the save fails.
	const handleDayChange = async (dayKey: string) => {
		if (!session) return;
		const picked = dateOfDayKey(dayKey);
		const savedDate = originalFormState.date_session || session.date_session;
		const dateSession = setDate(
			new Date(formState.date_session || session.date_session),
			{
				year: picked.getFullYear(),
				month: picked.getMonth(),
				date: picked.getDate(),
			},
		).toISOString();
		if (dateSession === savedDate) return;
		setFormState((prev) => ({ ...prev, date_session: dateSession }));
		const saved = await saveFields({ date_session: dateSession });
		if (!saved) {
			setFormState((prev) => ({ ...prev, date_session: savedDate }));
		}
	};

	// Saved when the field is left; a value that is not a body weight is not saved
	const handleBodyWeightDone = async () => {
		if (formState.body_weight === originalFormState.body_weight) return;
		// Not saved while it is out of bounds: the field says why and keeps what was typed
		const problem = bodyWeightProblem(formState.body_weight);
		setBodyWeightError(problem);
		if (problem) return;
		await saveFields({ body_weight: formState.body_weight });
	};

	// Saved when the field is left
	const handleCommentDone = async () => {
		if (formState.comment === originalFormState.comment) return;
		await saveFields({ comment: formState.comment });
	};

	// Sends what a guided session left on the phone, then marks the session done with its end time
	// (use-finish-session.ts). Nothing is marked done while sets are left unsent, unless the user
	// chooses to finish without them. Runs with completeGuard taken, and releases it unless it asks
	// what to do with the unsent sets (each answer of that alert releases it or runs this again).
	const completeSession = async (withoutUnsent = false) => {
		let asking = false;
		if (!session) {
			completeGuard.release();
			return;
		}
		// The weight the session holds, even outside the limits (imported or older), never blocks
		const weightProblem = bodyWeightProblem(
			formState.body_weight,
			originalFormState.body_weight,
		);
		if (weightProblem) {
			setBodyWeightError(weightProblem);
			Alert.alert("Poids de corps", weightProblem);
			completeGuard.release();
			return;
		}
		const weight = parseSetNumber(formState.body_weight);
		setIsCompleting(true);
		try {
			const result = await finishing.finish({
				session,
				slots: day?.slots ?? null,
				withoutUnsent,
				changes: {
					body_weight: weight,
					comment: formState.comment,
					date_session: formState.date_session || session.date_session,
				},
			});
			if (!result.ok) {
				const count = `${result.unsent} exercice${result.unsent > 1 ? "s" : ""}`;
				asking = true;
				Alert.alert(
					"Séries pas encore envoyées",
					`${count} de la séance guidée ${result.unsent > 1 ? "sont" : "est"} encore sur le téléphone. ${result.reason} La séance n’est pas terminée.`,
					[
						{
							text: "Annuler",
							style: "cancel",
							onPress: () => completeGuard.release(),
						},
						{
							text: "Terminer sans ces séries",
							style: "destructive",
							onPress: () =>
								Alert.alert(
									"Terminer sans ces séries ?",
									"Les séries qui n’ont pas été envoyées seront perdues.",
									[
										{
											text: "Annuler",
											style: "cancel",
											onPress: () => completeGuard.release(),
										},
										{
											text: "Terminer et les perdre",
											style: "destructive",
											onPress: () => completeSession(true),
										},
									],
								),
						},
						{ text: "Réessayer", onPress: () => completeSession() },
					],
				);
				return;
			}
			setOriginalFormState(formState);
			// The trophies won and the records beaten, in one alert
			await celebrateSession({
				sessionId: session.id,
				trophyLines: result.newTrophies.map(
					(trophy) =>
						`${trophyTitle(trophy.trophy_type)} (${trophy.description})`,
				),
				onDone: leave,
			});
		} catch (error) {
			Alert.alert(
				"Erreur",
				errorMessage(error, "Impossible d’enregistrer la séance. Réessaie."),
			);
		} finally {
			setIsCompleting(false);
			if (!asking) completeGuard.release();
		}
	};

	const handleCompleteSession = () => {
		if (!session || !completeGuard.take()) return;

		Alert.alert(
			"Terminer la séance",
			"Marquer cette séance comme terminée ?",
			[
				{
					text: "Annuler",
					style: "cancel",
					onPress: () => completeGuard.release(),
				},
				{
					text: "Terminer",
					style: "default",
					onPress: () => completeSession(),
				},
			],
			{ onDismiss: () => completeGuard.release() },
		);
	};

	const handleDeleteSession = async () => {
		if (!session) return;

		Alert.alert(
			"Supprimer la séance",
			"Cette action est définitive : les exercices de cette séance seront aussi supprimés.",
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Supprimer",
					style: "destructive",
					onPress: () =>
						deleteSession.mutate(session.id, {
							onSuccess: () => {
								// A deleted session's guided draft can never be sent: drop it, and the rest it may
								// still be counting (its notification and Live Activity)
								dropDraft(session.id).catch((error) =>
									console.warn("Guided session draft:", error),
								);
								leave();
							},
							onError: (error) =>
								Alert.alert(
									"Erreur",
									errorMessage(
										error,
										"Impossible de supprimer la séance. Réessaie.",
									),
								),
						}),
				},
			],
		);
	};

	const startExercise = (movementId: string, slotId: string) =>
		router.push({
			pathname: "/(protected)/logged-exercise/new",
			params: { sessionId: params.id, movementId, slotId },
		});

	const addExercise = () =>
		router.push({
			pathname: "/(protected)/logged-exercise/new",
			params: { sessionId: params.id },
		});

	// The guided session, or the « Routine express » of a day run as one
	const openRun = (isQuick: boolean) =>
		router.push({
			pathname: isQuick
				? "/(protected)/quick-session"
				: "/(protected)/guided-session",
			params: { sessionId: params.id },
		});

	const refreshDraft = () => {
		loadDraft(params.id).then(setDraft);
	};

	useEffect(() => {
		refreshDraft();
		return navigation.addListener("focus", refreshDraft);
	}, [navigation, params.id]);

	// Done on this phone and not on the server yet: its own screen has all of it
	const local = getDraft(params.id);
	if (!session && local?.session && hasWork(local) && !local.discarded) {
		return (
			<Redirect
				href={{
					pathname: local.session.isQuick
						? "/(protected)/quick-session"
						: "/(protected)/guided-session",
					params: { sessionId: params.id },
				}}
			/>
		);
	}

	if (!session) {
		// PGRST116: no such session (deleted, or not this account's); anything else is a load failure
		const notFound =
			(sessionQuery.error as { code?: string } | null)?.code === "PGRST116";
		const failed = !!sessionQuery.error && !notFound;
		return (
			<Screen
				state={{
					isLoading: sessionQuery.isLoading,
					error:
						failed &&
						errorMessage(
							sessionQuery.error,
							"Impossible de charger la séance.",
						),
					onRetry: () => sessionQuery.refetch(),
					empty: {
						message: "Séance introuvable : elle a peut-être été supprimée.",
						action: { label: "Retour", onPress: leave },
					},
				}}
			/>
		);
	}

	const hasDay = day !== null;
	// A day run as a « Routine express » opens its checklist instead of the guided session
	const isQuick = session.program_day?.execution_mode === "quick";
	// The day's program is still loading: its slots are not known yet
	const isDayLoading =
		Boolean(session.program_day_id) && programQuery.isLoading;
	const list = sessionList({
		slots: day?.slots ?? null,
		logged: session.logged_exercises,
		draftSlotIds: draft ? Object.keys(draft.exercises) : [],
		isDone: session.is_done,
	});
	const primary = primaryAction({
		list,
		isDone: session.is_done,
		hasDay,
		isQuick,
		hasDraft: draft !== null,
	});
	const choosingSlot =
		day?.slots.find((slot) => slot.id === choosingSlotId) ?? null;
	const hasTodo = list.rows.some((row) => row.kind === "todo");

	const pressRow = (row: SessionRow) => {
		if (row.kind === "logged")
			router.push({
				pathname: "/logged-exercise/[id]",
				params: { id: row.id },
			});
		else if (row.kind === "started") openRun(isQuick);
		else if (row.alternatives > 0) setChoosingSlotId(row.slotId);
		else startExercise(row.movementId, row.slotId);
	};

	const pressPrimary = () => {
		if (!primary) return;
		if (primary.kind === "add") addExercise();
		else if (primary.kind === "finish") handleCompleteSession();
		else openRun(primary.kind === "routine");
	};

	const primaryLabel = !primary
		? ""
		: primary.kind === "start"
			? "Commencer"
			: primary.kind === "resume"
				? `Reprendre · ${primary.name}`
				: primary.kind === "routine"
					? "Commencer"
					: primary.kind === "add"
						? "Ajouter un exercice"
						: isCompleting
							? "Enregistrement…"
							: "Terminer la séance";
	const PrimaryIcon =
		primary?.kind === "add"
			? PlusIcon
			: primary?.kind === "finish"
				? CheckCircleIcon
				: PlayIcon;

	return (
		<>
			{/* Each field is saved on its own (the day when picked, the weight and the note when left) */}
			<Screen
				keyboard
				refreshControl={
					<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
				}
			>
				<View className="gap-6">
					<SessionHeader
						title={session.program_day?.name ?? session.label ?? "Séance libre"}
						date={formState.date_session || session.date_session}
						isDone={session.is_done}
					/>

					{isPreview || isDayLoading ? (
						<ActivityIndicator />
					) : (
						<>
							{/* The one filled button of the screen (lib/session/session-list.ts primaryAction) */}
							{primary && (
								<View className="gap-2">
									<Button
										onPress={pressPrimary}
										isDisabled={primary.kind === "finish" && isCompleting}
									>
										<PrimaryIcon
											size={16}
											color={themeColors.accentForeground}
										/>
										<Button.Label numberOfLines={1}>
											{primaryLabel}
										</Button.Label>
									</Button>
								</View>
							)}

							<View className="gap-2">
								<View className="flex-row items-end justify-between gap-3 px-1">
									<Text
										className="flex-1 text-xs font-medium uppercase tracking-[0.5px] text-muted"
										accessibilityRole="header"
									>
										Exercices
									</Text>
									<Text className="text-sm text-muted">
										{progressText(list, hasDay)}
									</Text>
								</View>

								{list.rows.length === 0 && primary?.kind === "add" ? (
									<Text className="px-1 text-muted">
										Aucun exercice pour l’instant.
									</Text>
								) : (
									<ListGroup>
										{list.rows.map((row, index) => (
											<Fragment
												key={row.kind === "logged" ? row.id : row.slotId}
											>
												{index > 0 && <Separator className="mx-4" />}
												<SessionExerciseRow
													row={row}
													onPress={() => pressRow(row)}
												/>
											</Fragment>
										))}
										{/* Outside the program: discreet, the main button already says it for a free session */}
										{primary?.kind !== "add" && (
											<>
												{list.rows.length > 0 && <Separator className="mx-4" />}
												<ListGroup.Item
													onPress={addExercise}
													accessibilityRole="button"
													accessibilityHint="Saisit un exercice hors programme"
													className="active:opacity-70"
												>
													<ListGroup.ItemPrefix>
														<PlusIcon
															size={22}
															color={themeColors.mutedForeground}
														/>
													</ListGroup.ItemPrefix>
													<ListGroup.ItemContent>
														<ListGroup.ItemTitle>
															Ajouter un exercice
														</ListGroup.ItemTitle>
													</ListGroup.ItemContent>
													<ListGroup.ItemSuffix />
												</ListGroup.Item>
											</>
										)}
									</ListGroup>
								)}

								{hasTodo && (
									<Text className="px-1 text-sm text-muted">
										Touche un exercice pour noter à la main ce que tu as fait.
									</Text>
								)}
							</View>

							<SessionFields
								day={dayKeyOf(
									new Date(formState.date_session || session.date_session),
								)}
								bodyWeight={formState.body_weight}
								bodyWeightError={bodyWeightError}
								comment={formState.comment}
								lastComment={lastSession?.comment || null}
								onDayChange={handleDayChange}
								onBodyWeightChange={(value) => {
									setBodyWeightError(null);
									setFormState((prev) => ({ ...prev, body_weight: value }));
								}}
								onBodyWeightDone={handleBodyWeightDone}
								onCommentChange={(value) =>
									setFormState((prev) => ({ ...prev, comment: value }))
								}
								onCommentDone={handleCommentDone}
							/>

							<View className="items-center gap-1">
								{/* Finishing before every exercise is done: offered, never the main action */}
								{!session.is_done && primary?.kind !== "finish" && (
									<Button
										variant="outline"
										onPress={handleCompleteSession}
										isDisabled={isCompleting}
										className="self-stretch"
									>
										<Button.Label>
											{isCompleting ? "Enregistrement…" : "Terminer la séance"}
										</Button.Label>
									</Button>
								)}
								<Button
									variant="ghost"
									onPress={handleDeleteSession}
									isDisabled={isDeleting}
								>
									<Button.Label className="text-danger">
										{isDeleting ? "Suppression…" : "Supprimer la séance"}
									</Button.Label>
								</Button>
							</View>
						</>
					)}
				</View>
			</Screen>

			<SlotMovementSheet
				isOpen={choosingSlot !== null}
				title={choosingSlot?.movement.name ?? ""}
				choices={
					choosingSlot
						? [
								{
									id: choosingSlot.movement.id,
									name: choosingSlot.movement.name,
								},
								...choosingSlot.alternatives.map((alternative) => ({
									id: alternative.movement.id,
									name: alternative.movement.name,
									label: alternative.label,
								})),
							]
						: []
				}
				onChoose={(movementId) => {
					if (!choosingSlot) return;
					setChoosingSlotId(null);
					startExercise(movementId, choosingSlot.id);
				}}
				onClose={() => setChoosingSlotId(null)}
			/>
		</>
	);
}
