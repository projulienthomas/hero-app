import { LucideLoader2, SaveIcon } from "lucide-react-native";
import React, { useState } from "react";
import { Alert, ScrollView, View } from "react-native";

import { Button, Input, Label, useToast } from "heroui-native";
import { errorMessage } from "@/lib/errors";
import { useAuth } from "@/context/supabase-provider";
import { useProfile, useUpdateProfile } from "@/lib/queries/profile";
import { useThemeColors } from "@/lib/theme";

// The profile editor (Réglages → Profil). The theme is chosen in Réglages → Apparence.
export default function Informations() {
	const { session } = useAuth();
	const profile = useProfile();
	const updateProfile = useUpdateProfile();
	const themeColors = useThemeColors();
	const { toast } = useToast();

	const [formState, setFormState] = useState({
		firstName: "",
		lastName: "",
		email: "",
	});
	const [newPassword, setNewPassword] = useState("");
	const isLoading = updateProfile.isPending;

	// Fill the form once the profile is loaded (again only if it actually changed)
	const [filledFrom, setFilledFrom] = useState<typeof profile.data>(undefined);
	if (profile.data && profile.data !== filledFrom) {
		setFilledFrom(profile.data);
		setFormState({
			firstName: profile.data.first_name ?? "",
			lastName: profile.data.last_name ?? "",
			email: profile.data.email ?? session?.user.email ?? "",
		});
	}

	const handleChange = (field: string, value: string) => {
		setFormState({ ...formState, [field]: value });
	};

	const handleSubmit = () => {
		if (!profile.data || isLoading) return;
		updateProfile.mutate(
			{
				id: profile.data.id,
				firstName: formState.firstName,
				lastName: formState.lastName,
				email: formState.email,
				currentEmail: session?.user.email ?? null,
				password: newPassword,
			},
			{
				onSuccess: (result) => {
					toast.show({
						variant: "success",
						label: "Profil mis à jour",
						description: result.emailChangePending
							? "Confirme ta nouvelle adresse depuis l'email reçu."
							: undefined,
						// Long enough to read the email instruction
						duration: result.emailChangePending ? 6000 : undefined,
					});
					setNewPassword("");
				},
				onError: (error) =>
					Alert.alert(
						"Erreur",
						errorMessage(error, "Impossible d’enregistrer tes informations."),
					),
			},
		);
	};

	return (
		<>
			<View className="flex-1">
				{/* Form */}
				<ScrollView
					className="flex-1 p-4"
					showsVerticalScrollIndicator={false}
					keyboardShouldPersistTaps="handled"
				>
					<View style={{ gap: 24 }}>
						{/* First Name and Last Name */}
						<View className="flex-row" style={{ gap: 16 }}>
							<View className="flex-1" style={{ gap: 8 }}>
								<Label>Prénom</Label>
								<Input
									id="firstName"
									placeholder="Prénom"
									value={formState.firstName}
									onChangeText={(value) => handleChange("firstName", value)}
								/>
							</View>
							<View className="flex-1" style={{ gap: 8 }}>
								<Label>Nom</Label>
								<Input
									id="lastName"
									placeholder="Nom"
									value={formState.lastName}
									onChangeText={(value) => handleChange("lastName", value)}
								/>
							</View>
						</View>

						{/* Email */}
						<View style={{ gap: 8 }}>
							<Label>Email</Label>
							<Input
								id="email"
								placeholder="Email"
								value={formState.email}
								onChangeText={(value) => handleChange("email", value)}
								keyboardType="email-address"
								autoCapitalize="none"
							/>
						</View>

						{/* Password (only for email users) */}
						{session?.user.app_metadata.provider === "email" && (
							<View style={{ gap: 8 }}>
								<Label>Mot de passe</Label>
								<Input
									id="password"
									placeholder="Nouveau mot de passe"
									value={newPassword}
									onChangeText={setNewPassword}
									secureTextEntry
								/>
							</View>
						)}

						{/* Submit Button */}
						<Button
							onPress={handleSubmit}
							isDisabled={isLoading}
							className="flex-1"
							style={{ marginTop: 24 }}
						>
							{isLoading ? (
								<>
									<LucideLoader2
										size={16}
										color={themeColors.accentForeground}
									/>
									<Button.Label>
										{isLoading ? "Mise à jour..." : "Mettre à jour"}
									</Button.Label>
								</>
							) : (
								<>
									<SaveIcon size={16} color={themeColors.accentForeground} />
									<Button.Label>Mettre à jour</Button.Label>
								</>
							)}
						</Button>
					</View>
				</ScrollView>
			</View>
		</>
	);
}
