import { set as setDate } from "date-fns";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, View } from "react-native";

import { Button } from "heroui-native";
import { Screen } from "@/components/screen";
import { SessionDaySheet } from "@/components/session-day-sheet";
import { SessionExerciseCard } from "@/components/session-exercise-card";
import { SessionFields } from "@/components/session-fields";
import { SessionHeader } from "@/components/session-header";
import {
	SessionNextExercise,
	type NextExercise,
} from "@/components/session-next-exercise";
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
import { dropDraft, useFinishSession } from "@/lib/session/use-finish-session";
import { useThemeColors } from "@/lib/theme";
import {
	ArrowLeftIcon,
	CheckCircleIcon,
	PlayIcon,
	PlusIcon,
	TrashIcon,
} from "lucide-react-native";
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
	const [skippedExercises, setSkippedExercises] = useState<string[]>([]);
	const [isCompleting, setIsCompleting] = useState(false);
	const [refreshing, setRefreshing] = useState(false);
	const [isDaySheetOpen, setIsDaySheetOpen] = useState(false);
	// Why the body weight typed is not saved, once its field is left
	const [bodyWeightError, setBodyWeightError] = useState<string | null>(null);
	const [formState, setFormState] = useState<FormState>(EMPTY_FORM);
	const [originalFormState, setOriginalFormState] =
		useState<FormState>(EMPTY_FORM);
	// Held from the tap on « Terminer » until the finish is cancelled, refused or done: a double tap
	// stacks no second alert and finishes nothing twice (tap-guard.ts)
	const completeGuard = useRef(createTapGuard()).current;

	// First slot of the day not logged yet in this session (nor skipped), in program order
	const getNextExercise = (): NextExercise | null => {
		if (!day || !session) return null;

		const loggedMovementIds = session.logged_exercises.map(
			(exercise) => exercise.movement_id,
		);
		const loggedSlotIds = session.logged_exercises.map(
			(exercise) => exercise.slot_id,
		);

		const nextSlot = day.slots.find(
			(slot) =>
				!loggedSlotIds.includes(slot.id) &&
				!loggedMovementIds.includes(slot.movement_id) &&
				!skippedExercises.includes(slot.id),
		);
		if (!nextSlot) return null;

		return {
			slotId: nextSlot.id,
			movement: nextSlot.movement,
			alternatives: nextSlot.alternatives.map(
				(alternative) => alternative.movement,
			),
		};
	};
	const nextExercise = getNextExercise();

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

	const isGuidable = Boolean(session.program_day_id) && !session.is_done;
	// A day run as a « Routine express » opens its checklist instead of the guided session
	const isQuick = session.program_day?.execution_mode === "quick";
	const exerciseCount = session.logged_exercises.length;

	return (
		<>
			{/* Each field is saved on its own (the day when picked, the weight and the note when left) */}
			<Screen
				keyboard
				refreshControl={
					<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
				}
			>
				<SessionHeader
					title={session.program_day?.name ?? session.label ?? "Séance libre"}
					date={session.date_session}
					isDone={session.is_done}
					onOpenDay={
						session.program_day_id ? () => setIsDaySheetOpen(true) : null
					}
				/>

				{isPreview ? (
					<View className="mt-6">
						<ActivityIndicator />
					</View>
				) : (
					<>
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

						<View>
							<Text className="text-2xl font-bold">Exercices</Text>
							<Text className="text-sm text-muted">
								{exerciseCount} exercice{exerciseCount > 1 ? "s" : ""}{" "}
								{exerciseCount > 1 ? "faits" : "fait"}
							</Text>

							{isGuidable && (
								<Button
									onPress={() =>
										router.push({
											pathname: isQuick
												? "/(protected)/quick-session"
												: "/(protected)/guided-session",
											params: { sessionId: session.id },
										})
									}
									className="mt-4"
								>
									<PlayIcon size={16} color={themeColors.accentForeground} />
									<Button.Label>
										{isQuick ? "Routine express" : "Séance guidée"}
									</Button.Label>
								</Button>
							)}
							<Button
								variant={isGuidable ? "secondary" : "primary"}
								onPress={() =>
									router.push({
										pathname: "/(protected)/logged-exercise/new",
										params: { sessionId: session.id },
									})
								}
								className="my-4"
							>
								<PlusIcon
									size={16}
									color={
										isGuidable
											? themeColors.foreground
											: themeColors.accentForeground
									}
								/>
								<Button.Label>Ajouter un exercice</Button.Label>
							</Button>

							{/* A session holds a handful of exercises: a plain list inside the scroll view */}
							{session.logged_exercises.map((item) => (
								<SessionExerciseCard
									key={item.id}
									exercise={item}
									onPress={() =>
										router.push({
											pathname: "/logged-exercise/[id]",
											params: { id: item.id },
										})
									}
								/>
							))}

							{nextExercise && (
								<SessionNextExercise
									next={nextExercise}
									onStart={(movementId) =>
										startExercise(movementId, nextExercise.slotId)
									}
									onSkip={() =>
										setSkippedExercises([
											...skippedExercises,
											nextExercise.slotId,
										])
									}
								/>
							)}
						</View>

						<View className="mt-4 flex-row gap-2">
							<Button
								variant="outline"
								onPress={handleDeleteSession}
								isDisabled={isDeleting}
								className="flex-1"
							>
								<TrashIcon size={16} color={themeColors.destructive} />
								<Button.Label>
									{isDeleting ? "Suppression…" : "Supprimer"}
								</Button.Label>
							</Button>

							{!session.is_done ? (
								<Button
									onPress={handleCompleteSession}
									isDisabled={isCompleting}
									className="flex-1"
								>
									<CheckCircleIcon
										size={16}
										color={themeColors.accentForeground}
									/>
									<Button.Label>
										{isCompleting ? "Enregistrement…" : "Terminer"}
									</Button.Label>
								</Button>
							) : (
								<Button onPress={leave} className="flex-1">
									<ArrowLeftIcon
										size={16}
										color={themeColors.accentForeground}
									/>
									<Button.Label>Retour</Button.Label>
								</Button>
							)}
						</View>
					</>
				)}
			</Screen>

			<SessionDaySheet
				isOpen={isDaySheetOpen}
				title={day?.name ?? session.label ?? "Séance libre"}
				slots={day?.slots ?? null}
				onClose={() => setIsDaySheetOpen(false)}
			/>
		</>
	);
}
