// sign-up.tsx

import { zodResolver } from "@hookform/resolvers/zod";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { ActivityIndicator, Platform, View } from "react-native";
import * as z from "zod";

import { FormError } from "@/components/form-error";
import { Screen } from "@/components/screen";
import { Button } from "heroui-native";
import { Form, FormField, FormInput } from "@/components/ui/form";
import { Text } from "@/components/ui/text";
import { H1 } from "@/components/ui/typography";
import { useAuth } from "@/context/supabase-provider";
import { authErrorText } from "@/lib/auth-errors";
import { GoogleIcon } from "@/lib/icons/google";
import { useColorScheme } from "@/lib/useColorScheme";

const formSchema = z
	.object({
		email: z.string().email("Saisis une adresse e-mail valide."),
		password: z
			.string()
			.min(8, "Saisis au moins 8 caractères.")
			.max(64, "Saisis moins de 64 caractères.")
			.regex(
				/^(?=.*[a-z])/,
				"Ton mot de passe doit contenir au moins une minuscule.",
			)
			.regex(
				/^(?=.*[A-Z])/,
				"Ton mot de passe doit contenir au moins une majuscule.",
			)
			.regex(
				/^(?=.*[0-9])/,
				"Ton mot de passe doit contenir au moins un chiffre.",
			)
			.regex(
				/^(?=.*[!@#$%^&*])/,
				"Ton mot de passe doit contenir au moins un caractère spécial.",
			),
		confirmPassword: z.string().min(8, "Saisis au moins 8 caractères."),
	})
	.refine((data) => data.password === data.confirmPassword, {
		message: "Les mots de passe ne correspondent pas.",
		path: ["confirmPassword"],
	});

export default function SignUp() {
	const { signUp, signInWithGoogle, signInWithApple } = useAuth();
	const { isDarkColorScheme } = useColorScheme();

	const [isGoogleLoading, setIsGoogleLoading] = useState(false);
	const [isAppleLoading, setIsAppleLoading] = useState(false);
	const [isAppleAvailable, setIsAppleAvailable] = useState(false);
	// Why the last attempt failed, under the form
	const [authError, setAuthError] = useState<string | null>(null);
	// One sign-up request at a time (the button can be tapped again before the form re-renders)
	const isSigningUp = useRef(false);

	const form = useForm<z.infer<typeof formSchema>>({
		resolver: zodResolver(formSchema),
		defaultValues: {
			email: "",
			password: "",
			confirmPassword: "",
		},
	});

	useEffect(() => {
		const checkAppleAvailability = async () => {
			if (Platform.OS === "ios") {
				const available = await AppleAuthentication.isAvailableAsync();
				setIsAppleAvailable(available);
			}
		};
		checkAppleAvailability();
	}, []);

	async function onSubmit(data: z.infer<typeof formSchema>) {
		if (isSigningUp.current) return;
		isSigningUp.current = true;
		try {
			setAuthError(null);
			const result = await signUp(data.email, data.password);
			setAuthError(
				authErrorText(result.error, "Création du compte impossible. Réessaie."),
			);

			if (!result.error) {
				form.reset();
				// Navigation will happen via useEffect when session updates
				// Note: If email confirmation is required, session might be null
			}
		} catch (error: Error | any) {
			console.error(error.message);
			setAuthError(
				authErrorText(
					error.message ?? String(error),
					"Création du compte impossible. Réessaie.",
				),
			);
		} finally {
			isSigningUp.current = false;
		}
	}

	async function handleGoogleSignIn() {
		try {
			Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
			setIsGoogleLoading(true);
			setAuthError(null);
			const result = await signInWithGoogle();
			// Navigation will happen via useEffect when session updates
			setAuthError(
				authErrorText(
					result.error,
					"Connexion avec Google impossible. Réessaie.",
				),
			);
			if (result.error) {
				console.error("Google sign in error:", result.error);
			}
		} catch (error: Error | any) {
			console.error("Google sign in error:", error.message);
			setAuthError(
				authErrorText(
					error.message ?? String(error),
					"Connexion avec Google impossible. Réessaie.",
				),
			);
		} finally {
			setIsGoogleLoading(false);
		}
	}

	async function handleAppleSignIn() {
		try {
			Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
			setIsAppleLoading(true);
			setAuthError(null);
			const result = await signInWithApple();
			// Navigation will happen via useEffect when session updates
			setAuthError(
				authErrorText(
					result.error,
					"Connexion avec Apple impossible. Réessaie.",
				),
			);
			if (result.error) {
				console.error("Apple sign in error:", result.error);
			}
		} catch (error: Error | any) {
			console.error("Apple sign in error:", error.message);
			setAuthError(
				authErrorText(
					error.message ?? String(error),
					"Connexion avec Apple impossible. Réessaie.",
				),
			);
		} finally {
			setIsAppleLoading(false);
		}
	}

	return (
		// The submit button stays at the bottom, and above the keyboard while it is open
		<Screen
			keyboard
			background="plain"
			contentContainerClassName="flex-grow gap-4"
		>
			<View className="flex-1 gap-4 web:m-4">
				<H1 className="self-start">Inscription</H1>

				{/* Apple Sign Up Button - Only show on iOS when available */}
				{isAppleAvailable && (
					<View className="w-full">
						{isAppleLoading ? (
							<View className="h-11 items-center justify-center border border-border rounded-lg">
								<ActivityIndicator size="small" />
							</View>
						) : (
							<AppleAuthentication.AppleAuthenticationButton
								buttonType={
									AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
								}
								buttonStyle={
									isDarkColorScheme
										? AppleAuthentication.AppleAuthenticationButtonStyle
												.WHITE_OUTLINE
										: AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
								}
								cornerRadius={8}
								style={{ width: "100%", height: 44 }}
								onPress={handleAppleSignIn}
							/>
						)}
					</View>
				)}

				{/* Google Sign Up Button */}
				<Button
					variant="outline"
					onPress={handleGoogleSignIn}
					isDisabled={
						isGoogleLoading || isAppleLoading || form.formState.isSubmitting
					}
				>
					{isGoogleLoading ? (
						<ActivityIndicator size="small" />
					) : (
						<>
							<GoogleIcon size={16} />
							<Button.Label>Continuer avec Google</Button.Label>
						</>
					)}
				</Button>

				<Form {...form}>
					<View className="gap-4">
						<FormField
							control={form.control}
							name="email"
							render={({ field }) => (
								<FormInput
									label="E-mail"
									placeholder="E-mail"
									autoCapitalize="none"
									autoComplete="email"
									autoCorrect={false}
									keyboardType="email-address"
									{...field}
								/>
							)}
						/>
						<FormField
							control={form.control}
							name="password"
							render={({ field }) => (
								<FormInput
									label="Mot de passe"
									placeholder="Mot de passe"
									autoCapitalize="none"
									autoCorrect={false}
									secureTextEntry
									{...field}
								/>
							)}
						/>
						<FormField
							control={form.control}
							name="confirmPassword"
							render={({ field }) => (
								<FormInput
									label="Confirmer le mot de passe"
									placeholder="Confirmer le mot de passe"
									autoCapitalize="none"
									autoCorrect={false}
									secureTextEntry
									{...field}
								/>
							)}
						/>
					</View>
				</Form>
				<FormError message={authError} />
			</View>
			<Button
				onPress={() => form.handleSubmit(onSubmit)()}
				isDisabled={
					form.formState.isSubmitting || isGoogleLoading || isAppleLoading
				}
			>
				{form.formState.isSubmitting ? (
					<ActivityIndicator size="small" />
				) : (
					<Button.Label>Créer mon compte</Button.Label>
				)}
			</Button>
		</Screen>
	);
}
