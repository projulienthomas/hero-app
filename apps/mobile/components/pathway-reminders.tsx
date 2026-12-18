import * as Haptics from "expo-haptics";
import { Button, Input, TextArea } from "heroui-native";
import { Bell, BellRing, Check, Plus } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { FormError } from "@/components/form-error";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { addDays } from "@/lib/journal/dates";
import { shortDay } from "@/lib/pathway/explain";
import type { DayKey } from "@/lib/pathway/model";
import {
	draftFromReminder,
	emptyReminderDraft,
	REMINDER_LABEL_MAX,
	REMINDER_NOTE_MAX,
	reminderStates,
	reminderWhenText,
	validateReminderDraft,
	type ReminderDraft,
	type ReminderField,
	type ReminderState,
} from "@/lib/pathway/reminders";
import {
	useDeleteReminder,
	useMarkReminderDone,
	useSaveReminder,
} from "@/lib/queries/pathways";
import type { PathwayDetail, ReminderRow } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// « Fait » on a due reminder: dated on the user's local day
function DoneButton(props: { reminder: ReminderRow; today: DayKey }) {
	const markDone = useMarkReminderDone();
	return (
		<Button
			size="sm"
			variant="secondary"
			isDisabled={markDone.isPending}
			accessibilityLabel={`Marquer « ${props.reminder.label} » comme fait`}
			onPress={() =>
				markDone.mutate(
					{ id: props.reminder.id, doneOn: props.today },
					{
						onSuccess: () =>
							Haptics.notificationAsync(
								Haptics.NotificationFeedbackType.Success,
							),
						onError: (error) =>
							Alert.alert(
								"Erreur",
								errorMessage(error, "Impossible de marquer le rappel."),
							),
					},
				)
			}
		>
			<Button.Label>Fait</Button.Label>
		</Button>
	);
}

// A reminder due now, inside the home screen's « Mon parcours »: its title, since when, and « Fait »
export function DueReminderRow(props: {
	state: ReminderState<ReminderRow>;
	today: DayKey;
	/** The pathway's name, for a track's reminder */
	pathwayName?: string;
}) {
	const colors = useThemeColors();
	const when = reminderWhenText(props.state, props.today, shortDay);
	return (
		<View
			className="mb-3 flex-row items-center gap-3 rounded-xl bg-accent-soft p-3"
			accessible={false}
		>
			<BellRing size={18} color={colors.brand} />
			<View className="flex-1">
				<Text className="text-sm font-medium" numberOfLines={2}>
					{props.state.reminder.label}
				</Text>
				<Text className="text-xs text-muted" numberOfLines={1}>
					{[props.pathwayName, when].filter(Boolean).join(" · ")}
				</Text>
			</View>
			<DoneButton reminder={props.state.reminder} today={props.today} />
		</View>
	);
}

// The sheet that adds or edits a reminder: the pathway's day it is due, its title and a note
function ReminderSheet(props: {
	pathwayId: string;
	/** null: closed; "new": a new reminder */
	editing: ReminderRow | "new" | null;
	startedOn: DayKey | null;
	today: DayKey;
	onClose: () => void;
}) {
	const saveReminder = useSaveReminder();
	const deleteReminder = useDeleteReminder();
	const markDone = useMarkReminderDone();
	const [draft, setDraft] = useState<ReminderDraft>(emptyReminderDraft());
	const [problem, setProblem] = useState<{
		message: string;
		field: ReminderField;
	} | null>(null);
	// The draft starts again from the reminder each time the sheet opens on one
	const [openedOn, setOpenedOn] = useState<ReminderRow | "new" | null>(null);
	if (props.editing !== openedOn) {
		setOpenedOn(props.editing);
		setProblem(null);
		if (props.editing !== null) {
			setDraft(
				props.editing === "new"
					? emptyReminderDraft()
					: draftFromReminder(props.editing),
			);
		}
	}

	const existing = props.editing === "new" ? null : props.editing;
	const errorFor = (field: ReminderField) =>
		problem?.field === field ? problem.message : null;
	const fail = (fallback: string) => (error: unknown) =>
		Alert.alert("Erreur", errorMessage(error, fallback));
	// The day the typed "Jour n" falls on, once the pathway has started
	const typedDay = Number(draft.day.trim());
	const dueOn =
		props.startedOn && Number.isInteger(typedDay) && typedDay >= 1
			? addDays(props.startedOn, typedDay - 1)
			: null;

	const save = () => {
		const result = validateReminderDraft(draft);
		if (!result.ok) {
			setProblem({ message: result.message, field: result.field });
			return;
		}
		saveReminder.mutate(
			{
				id: existing?.id ?? null,
				pathwayId: props.pathwayId,
				values: result.values,
			},
			{
				onSuccess: props.onClose,
				onError: fail("Impossible d’enregistrer le rappel."),
			},
		);
	};

	const confirmDelete = () => {
		if (!existing) return;
		Alert.alert(`Supprimer « ${existing.label} » ?`, undefined, [
			{ text: "Annuler", style: "cancel" },
			{
				text: "Supprimer",
				style: "destructive",
				onPress: () =>
					deleteReminder.mutate(existing.id, {
						onSuccess: props.onClose,
						onError: fail("Impossible de supprimer le rappel."),
					}),
			},
		]);
	};

	return (
		<Sheet
			isOpen={props.editing !== null}
			onClose={props.onClose}
			title={existing ? "Rappel" : "Nouveau rappel"}
		>
			<View className="gap-3">
				<View>
					<Text className="mb-1 text-sm text-muted">Jour du parcours</Text>
					<Input
						variant="secondary"
						isInvalid={errorFor("day") !== null}
						value={draft.day}
						onChangeText={(day) => setDraft({ ...draft, day })}
						keyboardType="number-pad"
						placeholder="Par exemple 43"
						maxLength={4}
						accessibilityLabel="Jour du parcours"
					/>
					<Text className="mt-1 text-xs text-muted">
						{dueOn
							? `Le ${shortDay(dueOn)}. Le jour 1 est celui où le parcours a commencé.`
							: "Le jour 1 est celui où le parcours commence."}
					</Text>
					<FormError message={errorFor("day")} />
				</View>
				<View>
					<Text className="mb-1 text-sm text-muted">Titre</Text>
					<Input
						variant="secondary"
						isInvalid={errorFor("label") !== null}
						value={draft.label}
						onChangeText={(label) => setDraft({ ...draft, label })}
						placeholder="Par exemple « Bilan »"
						maxLength={REMINDER_LABEL_MAX}
						accessibilityLabel="Titre du rappel"
					/>
					<FormError message={errorFor("label")} />
				</View>
				<View>
					<Text className="mb-1 text-sm text-muted">Note</Text>
					<TextArea
						isInvalid={errorFor("note") !== null}
						value={draft.note}
						onChangeText={(note) => setDraft({ ...draft, note })}
						placeholder="Facultatif : ce qu’il y a à faire ce jour-là"
						maxLength={REMINDER_NOTE_MAX}
						accessibilityLabel="Note du rappel"
					/>
					<FormError message={errorFor("note")} />
				</View>
				<Button isDisabled={saveReminder.isPending} onPress={save}>
					{saveReminder.isPending && <ActivityIndicator size="small" />}
					<Button.Label>Enregistrer</Button.Label>
				</Button>
				{existing && (
					<>
						<Button
							variant="secondary"
							isDisabled={markDone.isPending}
							onPress={() =>
								markDone.mutate(
									{
										id: existing.id,
										doneOn: existing.done_on ? null : props.today,
									},
									{
										onSuccess: props.onClose,
										onError: fail("Impossible de marquer le rappel."),
									},
								)
							}
						>
							<Button.Label>
								{existing.done_on ? "Remettre à faire" : "Marquer comme fait"}
							</Button.Label>
						</Button>
						<Button
							variant="danger-soft"
							isDisabled={deleteReminder.isPending}
							onPress={confirmDelete}
						>
							<Button.Label>Supprimer le rappel</Button.Label>
						</Button>
					</>
				)}
			</View>
		</Sheet>
	);
}

// « Rappels » on the pathway screen: the reminders due (with « Fait »), those to come with their day,
// then those done. A tap edits one; « Ajouter » writes a new one. Never read to decide anything.
export function PathwayReminders(props: {
	pathway: PathwayDetail;
	startedOn: DayKey | null;
	today: DayKey;
}) {
	const colors = useThemeColors();
	const [editing, setEditing] = useState<ReminderRow | "new" | null>(null);
	const states = reminderStates(
		props.pathway.reminders,
		props.startedOn,
		props.today,
	);

	return (
		<View className="gap-1">
			<View className="flex-row items-center justify-between px-1 pb-1">
				<Text className="text-lg font-semibold">Rappels</Text>
				<Pressable
					onPress={() => setEditing("new")}
					accessibilityRole="button"
					accessibilityLabel="Ajouter un rappel"
					hitSlop={8}
					className="flex-row items-center gap-1 active:opacity-70"
				>
					<Plus size={16} color={colors.brand} />
					<Text className="text-base text-accent">Ajouter</Text>
				</Pressable>
			</View>
			{states.length === 0 ? (
				<View className="rounded-card bg-surface p-4">
					<Text className="text-sm text-muted">
						Aucun rappel. Un rappel s’affiche ici et sur l’accueil le jour du
						parcours que tu choisis, jusqu’à ce que tu le dises fait.
					</Text>
				</View>
			) : (
				<View className="rounded-card bg-surface px-4 py-1">
					{states.map((state, index) => (
						<Pressable
							key={state.reminder.id}
							onPress={() => setEditing(state.reminder)}
							accessibilityRole="button"
							accessibilityHint="Modifier le rappel"
							className={cn(
								"flex-row items-center gap-3 py-3 active:opacity-70",
								index > 0 && "border-t border-border",
							)}
						>
							<View
								className={cn(
									"h-7 w-7 items-center justify-center rounded-full",
									state.status === "due" ? "bg-accent-soft" : "bg-default",
								)}
							>
								{state.status === "done" ? (
									<Check size={13} color={colors.mutedForeground} />
								) : state.status === "due" ? (
									<BellRing size={13} color={colors.brand} />
								) : (
									<Bell size={13} color={colors.mutedForeground} />
								)}
							</View>
							<View className="flex-1 gap-0.5">
								<Text
									className={cn(
										"text-base",
										state.status === "due" ? "font-semibold" : "font-medium",
										state.status === "done" && "text-muted",
									)}
								>
									{state.reminder.label}
								</Text>
								<Text
									className={cn(
										"text-sm",
										state.status === "due" ? "text-accent" : "text-muted",
									)}
								>
									{reminderWhenText(state, props.today, shortDay)}
								</Text>
								{state.reminder.note && state.status !== "done" ? (
									<Text className="text-sm text-muted" numberOfLines={3}>
										{state.reminder.note}
									</Text>
								) : null}
							</View>
							{state.status === "due" && (
								<DoneButton reminder={state.reminder} today={props.today} />
							)}
						</Pressable>
					))}
				</View>
			)}
			<ReminderSheet
				pathwayId={props.pathway.id}
				editing={editing}
				startedOn={props.startedOn}
				today={props.today}
				onClose={() => setEditing(null)}
			/>
		</View>
	);
}
