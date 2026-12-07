import { useRouter } from "expo-router";
import { Button, Input, Label, useToast } from "heroui-native";
import { Trash2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { z } from "zod";

import { FormError } from "@/components/form-error";
import { useUnsavedChangesGuard } from "@/components/form-guard";
import { CloseHeader, FormHeader } from "@/components/form-header";
import { FormScreen, useFormScroll } from "@/components/form-screen";
import { Screen } from "@/components/screen";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";
import { confirmsDeletion, DELETION_WORD } from "@/lib/account/deletion";
import { errorMessage } from "@/lib/errors";
import { issueFor, isSameForm, type FieldIssue } from "@/lib/form";
import { useProfile, useUpdateProfile } from "@/lib/queries/profile";
import { useThemeColors } from "@/lib/theme";

type Field = "email" | "password";

type FormState = {
	firstName: string;
	lastName: string;
	email: string;
	password: string;
};

const EMPTY_FORM: FormState = {
	firstName: "",
	lastName: "",
	email: "",
	password: "",
};

const emailSchema = z.string().email("Saisis une adresse e-mail valide.");

// The rules of the sign-up form: a new password is not weaker than a first one
const passwordSchema = z
	.string()
	.min(8, "Saisis au moins 8 caractères.")
	.max(64, "Saisis moins de 64 caractères.")
	.regex(/[a-z]/, "Ton mot de passe doit contenir au moins une minuscule.")
	.regex(/[A-Z]/, "Ton mot de passe doit contenir au moins une majuscule.")
	.regex(/[0-9]/, "Ton mot de passe doit contenir au moins un chiffre.")
	.regex(
		/[!@#$%^&*]/,
		"Ton mot de passe doit contenir au moins un caractère spécial.",
	);

// Every problem of the form, in the order of the screen. The email is only checked once changed, the
// password once one is typed.
function formIssues(form: FormState, initial: FormState): FieldIssue<Field>[] {
	const found: FieldIssue<Field>[] = [];
	const email = emailSchema.safeParse(form.email.trim());
	if (form.email !== initial.email && !email.success) {
		found.push({ field: "email", message: email.error.issues[0].message });
	}
	if (form.password !== "") {
		const password = passwordSchema.safeParse(form.password);
		if (!password.success) {
			found.push({
				field: "password",
				message: password.error.issues[0].message,
			});
		}
	}
	return found;
}

// The last block of the profile: deleting the account. An alert says what goes, then the word typed
// in a field arms the button; nothing is deleted before both (docs/adr/0009-account-deletion.md).
function DeleteAccount(props: {
	isDeleting: boolean;
	setIsDeleting: (value: boolean) => void;
}) {
	const { deleteAccount, session } = useAuth();
	const colors = useThemeColors();

	const [isConfirming, setIsConfirming] = useState(false);
	const [typed, setTyped] = useState("");
	const isDeleting = props.isDeleting;

	// The app cannot revoke a Sign in with Apple authorization itself (ADR-0009): the user can, in iOS
	const withApple = (session?.user.app_metadata.providers ?? []).includes(
		"apple",
	);

	const ask = () =>
		Alert.alert(
			"Supprimer ton compte ?",
			"Ton compte et tout ce qu’il contient sont supprimés définitivement\u00a0: programmes, séances, exercices, trophées, journal, parcours et feedbacks. Ils ne pourront pas être récupérés. Pour les garder, exporte tes données avant (Réglages → Exporter mes données)." +
				(withApple
					? "\n\nPour retirer aussi l’accès de Hero App à ton identifiant Apple : Réglages de l’iPhone → ton nom → Connexion et sécurité → Se connecter avec Apple."
					: ""),
			[
				{ text: "Annuler", style: "cancel" },
				{
					text: "Continuer",
					style: "destructive",
					onPress: () => setIsConfirming(true),
				},
			],
		);

	const cancel = () => {
		setIsConfirming(false);
		setTyped("");
	};

	const remove = async () => {
		if (!confirmsDeletion(typed) || isDeleting) return;
		props.setIsDeleting(true);
		const { error } = await deleteAccount();
		// On success the signed-in screens are gone: the welcome screen is shown
		if (error) {
			props.setIsDeleting(false);
			Alert.alert("Compte non supprimé", error);
		}
	};

	if (!isConfirming) {
		return (
			<View className="mt-6 gap-2">
				<Button variant="danger-soft" onPress={ask}>
					<Trash2 size={16} color={colors.destructive} />
					<Button.Label>Supprimer mon compte</Button.Label>
				</Button>
			</View>
		);
	}

	return (
		<View className="mt-6 gap-3">
			<View className="gap-2">
				<Label>{`Pour confirmer, tape ${DELETION_WORD}`}</Label>
				<Input
					value={typed}
					onChangeText={setTyped}
					autoCapitalize="characters"
					autoCorrect={false}
					autoComplete="off"
					editable={!isDeleting}
					onSubmitEditing={remove}
				/>
				<Text className="text-xs text-muted">
					Ton compte et toutes tes données sont supprimés définitivement.
				</Text>
			</View>
			<Button
				variant="danger-soft"
				isDisabled={!confirmsDeletion(typed) || isDeleting}
				onPress={remove}
			>
				{isDeleting ? (
					<ActivityIndicator size="small" color={colors.destructive} />
				) : (
					<Trash2 size={16} color={colors.destructive} />
				)}
				<Button.Label>
					{isDeleting ? "Suppression…" : "Supprimer définitivement"}
				</Button.Label>
			</Button>
			<Button variant="secondary" isDisabled={isDeleting} onPress={cancel}>
				<Button.Label>Annuler</Button.Label>
			</Button>
		</View>
	);
}

// The profile editor (Réglages → Profil), as a modal. The theme is chosen in Réglages → Apparence.
// Deleting the account is its last block.
export default function Profile() {
	const router = useRouter();
	const { session } = useAuth();
	const profile = useProfile();
	const updateProfile = useUpdateProfile();
	const { toast } = useToast();

	const [formState, setFormState] = useState<FormState>(EMPTY_FORM);
	// The form as loaded, to know whether it changed
	const [initialForm, setInitialForm] = useState<FormState>(EMPTY_FORM);
	// Problems are shown once a save was tried, and follow the edits from then on
	const [submitted, setSubmitted] = useState(false);
	// While the account is being deleted, the header neither closes nor saves
	const [isDeleting, setIsDeleting] = useState(false);
	const scroll = useFormScroll();

	const isSaving = updateProfile.isPending;
	const isDirty = !isSameForm(formState, initialForm);
	const guard = useUnsavedChangesGuard(isDirty);
	const issues = submitted ? formIssues(formState, initialForm) : [];

	// Fill the form once the profile is loaded (again only if it actually changed), without
	// overwriting changes being made
	const [filledFrom, setFilledFrom] = useState<typeof profile.data>(undefined);
	if (profile.data && profile.data !== filledFrom && !isDirty) {
		const loaded: FormState = {
			firstName: profile.data.first_name ?? "",
			lastName: profile.data.last_name ?? "",
			email: profile.data.email ?? session?.user.email ?? "",
			password: "",
		};
		setFilledFrom(profile.data);
		setFormState(loaded);
		setInitialForm(loaded);
	}

	const setField = (field: keyof FormState, value: string) =>
		setFormState({ ...formState, [field]: value });

	const handleSave = () => {
		if (!profile.data || isSaving || isDeleting) return;
		const found = formIssues(formState, initialForm);
		if (found.length > 0) {
			setSubmitted(true);
			scroll.reveal(found[0].field);
			return;
		}
		updateProfile.mutate(
			{
				id: profile.data.id,
				firstName: formState.firstName.trim(),
				lastName: formState.lastName.trim(),
				email: formState.email.trim(),
				currentEmail: session?.user.email ?? null,
				password: formState.password,
			},
			{
				onSuccess: (result) => {
					toast.show({
						variant: "success",
						label: "Profil mis à jour",
						description: result.emailChangePending
							? "Confirme ta nouvelle adresse depuis l’e-mail reçu."
							: undefined,
						// Long enough to read the email instruction
						duration: result.emailChangePending ? 6000 : undefined,
					});
					guard.leave(() => router.back());
				},
				// The form keeps its values so the user can retry
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer tes informations."),
					),
			},
		);
	};

	if (!profile.data) {
		return (
			<>
				<CloseHeader onClose={() => router.back()} />
				<Screen
					state={{
						isLoading: profile.isLoading,
						error:
							!profile.isLoading &&
							errorMessage(profile.error, "Impossible de charger ton profil."),
						onRetry: () => profile.refetch(),
					}}
				/>
			</>
		);
	}

	return (
		<FormScreen scroll={scroll}>
			<FormHeader
				canSave={isDirty && !isDeleting}
				isSaving={isSaving}
				isDisabled={isDeleting}
				onSave={handleSave}
				onCancel={() => router.back()}
			/>
			<View className="flex-row gap-4">
				<View className="flex-1 gap-2">
					<Label>Prénom</Label>
					<Input
						placeholder="Prénom"
						value={formState.firstName}
						onChangeText={(value) => setField("firstName", value)}
						textContentType="givenName"
					/>
				</View>
				<View className="flex-1 gap-2">
					<Label>Nom</Label>
					<Input
						placeholder="Nom"
						value={formState.lastName}
						onChangeText={(value) => setField("lastName", value)}
						textContentType="familyName"
					/>
				</View>
			</View>

			<View ref={scroll.field("email")} className="gap-2">
				<Label>E-mail</Label>
				<Input
					ref={scroll.input("email")}
					isInvalid={issueFor(issues, "email") !== null}
					placeholder="E-mail"
					value={formState.email}
					onChangeText={(value) => setField("email", value)}
					keyboardType="email-address"
					autoCapitalize="none"
					autoCorrect={false}
					textContentType="emailAddress"
				/>
				<FormError message={issueFor(issues, "email")} />
			</View>

			{/* Only an account created with an email has a password */}
			{session?.user.app_metadata.provider === "email" && (
				<View ref={scroll.field("password")} className="gap-2">
					<Label>Mot de passe</Label>
					<Input
						ref={scroll.input("password")}
						isInvalid={issueFor(issues, "password") !== null}
						placeholder="Nouveau mot de passe"
						value={formState.password}
						onChangeText={(value) => setField("password", value)}
						secureTextEntry
						textContentType="newPassword"
					/>
					<FormError message={issueFor(issues, "password")} />
				</View>
			)}

			<DeleteAccount isDeleting={isDeleting} setIsDeleting={setIsDeleting} />
		</FormScreen>
	);
}
