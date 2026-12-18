// sign-in.tsx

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

const formSchema = z.object({
	email: z.string().email("Saisis une adresse e-mail valide."),
	password: z
		.string()
		.min(8, "Saisis au moins 8 caractères.")
		.max(64, "Saisis moins de 64 caractères."),
});

export default function SignIn() {
	const { signIn, signInWithGoogle, signInWithApple } = useAuth();
	const { isDarkColorScheme } = useColorScheme();
	const [isGoogleLoading, setIsGoogleLoading] = useState(false);
	const [isAppleLoading, setIsAppleLoading] = useState(false);
	const [isAppleAvailable, setIsAppleAvailable] = useState(false);
	// Why the last attempt failed, under the form
	const [authError, setAuthError] = useState<string | null>(null);
	// One sign-in request at a time (autofill, the Go key and the button can all submit)
	const isSigningIn = useRef(false);

	const form = useForm<z.infer<typeof formSchema>>({
		resolver: zodResolver(formSchema),
		defaultValues: {
			email: "",
			password: "",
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
		if (isSigningIn.current) return;
		isSigningIn.current = true;
		try {
			setAuthError(null);
			const result = await signIn(data.email, data.password);
			setAuthError(
				authErrorText(result.error, "Connexion impossible. Réessaie."),
			);

			if (!result.error) {
				form.reset();
				// Navigation will happen via useEffect when session updates
			}
		} catch (error: Error | any) {
			console.error(error.message);
			setAuthError(
				authErrorText(
					error.message ?? String(error),
					"Connexion impossible. Réessaie.",
				),
			);
		} finally {
			isSigningIn.current = false;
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
				<H1 className="self-start">Connexion</H1>

				{/* Apple Sign In Button - Only show on iOS when available */}
				{isAppleAvailable && (
					<View className="w-full">
						{isAppleLoading ? (
							<View className="h-11 items-center justify-center border border-border rounded-lg">
								<ActivityIndicator size="small" />
							</View>
						) : (
							<AppleAuthentication.AppleAuthenticationButton
								buttonType={
									AppleAuthentication.AppleAuthenticationButtonType.CONTINUE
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

				{/* Google Sign In Button */}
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
									textContentType="username"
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
									autoComplete="current-password"
									textContentType="password"
									autoCorrect={false}
									secureTextEntry
									returnKeyType="go"
									onSubmitEditing={() => form.handleSubmit(onSubmit)()}
									{...field}
									onChange={(value) => {
										// The form's current value, not this render's: keystrokes can arrive
										// faster than renders
										const previous = form.getValues("password");
										field.onChange(value);
										// Keychain autofill (Face ID) fills the whole password at once: sign in
										// straight away. Deferred so the email filled with it is in the form too.
										if (previous === "" && value.length >= 8) {
											setTimeout(() => {
												const email = form.getValues("email");
												if (formSchema.shape.email.safeParse(email).success) {
													form.handleSubmit(onSubmit)();
												}
											}, 0);
										}
									}}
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
					<Button.Label>Se connecter</Button.Label>
				)}
			</Button>
		</Screen>
	);
}
