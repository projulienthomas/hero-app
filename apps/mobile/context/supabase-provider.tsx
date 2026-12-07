import { SplashScreen } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
	createContext,
	PropsWithChildren,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

import { Session } from "@supabase/supabase-js";

import {
	forgetStoredSession,
	loadStoredSession,
	supabase,
} from "@/config/supabase";
import { leaveDevice } from "@/lib/account/leave-device";
import { AUTH_CANCELED, oauthFailure } from "@/lib/auth-errors";
import { errorMessage } from "@/lib/errors";
import { queryClient } from "@/lib/queries/client";
import { clearPersistedQueries } from "@/lib/queries/persist";
import { clearAllDrafts } from "@/lib/session/draft-storage";
import { clearSnoozes } from "@/lib/pathway/snooze-storage";
import { cancelReminders } from "@/lib/reminders/schedule";
import { clearReminderSettings } from "@/lib/reminders/storage";
import { clearTimer } from "@/lib/timer/storage";
import { clearExportFiles } from "@/lib/share-file";
import { scheduleRestNotification } from "@/lib/session/rest-notification";

import * as AppleAuthentication from "expo-apple-authentication";
import { makeRedirectUri } from "expo-auth-session";
import * as Crypto from "expo-crypto";

SplashScreen.preventAutoHideAsync();

// The parameters of an OAuth redirect, from its query and its hash
function redirectParams(url: string): Record<string, string> {
	const parsed = new URL(url);
	const params = Object.fromEntries(parsed.searchParams);
	new URLSearchParams(parsed.hash.replace(/^#/, "")).forEach((value, key) => {
		params[key] = value;
	});
	return params;
}

// The message of an error thrown by an auth call
function thrownMessage(error: unknown): string {
	return error instanceof Error ? error.message : "Unknown error occurred";
}

// The deletion runs in one transaction: when it fails, nothing was deleted
const DELETE_ACCOUNT_FAILED =
	"Impossible de supprimer ton compte\u00a0: rien n’a été supprimé. Réessaie.";

// What a signed-out user leaves on the device: the queries in memory and their device copy, guided
// session drafts, pathway snoozes, the rest notification, reminders and their settings, the timer and
// the export files. Run on SIGNED_OUT and after an account deletion; running it twice is harmless.
function clearDeviceData() {
	queryClient.clear();
	clearPersistedQueries().catch((error) => console.warn("Query cache:", error));
	clearAllDrafts().catch((error) =>
		console.warn("Guided session drafts:", error),
	);
	clearSnoozes().catch((error) => console.warn("Pathway snoozes:", error));
	scheduleRestNotification(null, null);
	cancelReminders();
	clearReminderSettings().catch((error) =>
		console.warn("Reminder settings:", error),
	);
	clearTimer().catch((error) => console.warn("Timer:", error));
	clearExportFiles();
}

// Configure WebBrowser for OAuth
WebBrowser.maybeCompleteAuthSession();

type AuthState = {
	session: Session | null;
	authenticated: boolean;
	// True during the initial load and during every auth operation
	isLoading: boolean;
	// True once the initial session is known (stored session or first auth event); never false again
	isReady: boolean;
	signUp: (
		email: string,
		password: string,
	) => Promise<{ error: string | null }>;
	signIn: (
		email: string,
		password: string,
	) => Promise<{ error: string | null }>;
	signInWithGoogle: () => Promise<{ error: string | null }>;
	signInWithApple: () => Promise<{ error: string | null }>;
	signOut: () => Promise<{ error: string | null }>;
	// Deletes the account and everything in it on the server, then signs out of this device.
	// The error is a French sentence; on an error the user is still signed in.
	deleteAccount: () => Promise<{ error: string | null }>;
};

export const AuthContext = createContext<AuthState>({
	session: null,
	authenticated: false,
	isLoading: true,
	isReady: false,
	signUp: async () => ({ error: null }),
	signIn: async () => ({ error: null }),
	signInWithGoogle: async () => ({ error: null }),
	signInWithApple: async () => ({ error: null }),
	signOut: async () => ({ error: null }),
	deleteAccount: async () => ({ error: null }),
});

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: PropsWithChildren) {
	const [session, setSession] = useState<Session | null>(null);
	const [authenticated, setAuthenticated] = useState(false);
	const [isLoading, setIsLoading] = useState(true);
	const [isReady, setIsReady] = useState(false);

	const oauthRedirectUrl = makeRedirectUri({
		scheme: "hero-app",
		path: "auth",
	});

	const signUp = async (email: string, password: string) => {
		setIsLoading(true);
		try {
			const { data, error } = await supabase.auth.signUp({
				email,
				password,
				options: { emailRedirectTo: oauthRedirectUrl },
			});

			if (error) {
				console.error("Error signing up:", error);
				setIsLoading(false);
				return { error: error.message };
			}

			if (data.session) {
				setSession(data.session);
				setAuthenticated(true);
				return { error: null };
			}

			setIsLoading(false);
			return { error: null };
		} catch (error) {
			// The request itself failed (network, session storage)
			console.error("Error signing up:", error);
			setIsLoading(false);
			return { error: thrownMessage(error) };
		}
	};

	const signIn = async (email: string, password: string) => {
		setIsLoading(true);
		try {
			const { data, error } = await supabase.auth.signInWithPassword({
				email,
				password,
			});

			if (error) {
				console.error("Error signing in:", error);
				setIsLoading(false);
				return { error: error.message };
			}

			if (data.session) {
				setSession(data.session);
				setAuthenticated(true);
			}

			return { error: null };
		} catch (error) {
			// The request itself failed (network, session storage)
			console.error("Error signing in:", error);
			setIsLoading(false);
			return { error: thrownMessage(error) };
		}
	};

	const signInWithGoogle = async () => {
		setIsLoading(true);
		try {
			const { data, error } = await supabase.auth.signInWithOAuth({
				provider: "google",
				options: {
					redirectTo: oauthRedirectUrl,
					skipBrowserRedirect: true,
					queryParams: {
						access_type: "offline",
						prompt: "consent",
					},
				},
			});

			if (error) {
				console.error("Error creating OAuth URL:", error);
				setIsLoading(false);
				return { error: error.message };
			}

			// Open the OAuth URL in the browser
			const result = await WebBrowser.openAuthSessionAsync(
				data.url,
				oauthRedirectUrl,
			);

			// Closed sheet or consent refused: canceled, said nothing; anything else is a failure
			const failure = oauthFailure(
				result.type,
				result.type === "success" ? redirectParams(result.url) : {},
			);
			if (failure) {
				setIsLoading(false);
				return { error: failure };
			}

			if (result.type === "success") {
				const queryParams = redirectParams(result.url);

				if ("code" in queryParams) {
					const { error: exchangeError } =
						await supabase.auth.exchangeCodeForSession(
							String(queryParams.code),
						);
					if (exchangeError) {
						console.error("Error exchanging code for session:", exchangeError);
						setIsLoading(false);
						return { error: exchangeError.message };
					}
					return { error: null };
				}

				// Supabase may put tokens in the hash. Convert # → ? so it is read as a query.
				const fixedUrl = result.url.replace("#", "?");
				const hashParams = redirectParams(fixedUrl);

				if ("access_token" in hashParams && "refresh_token" in hashParams) {
					await supabase.auth.setSession({
						access_token: String(hashParams.access_token),
						refresh_token: String(hashParams.refresh_token),
					}); // ✅ updates the onAuthStateChange listener
					return { error: null };
				}

				setIsLoading(false);
				return { error: "Missing OAuth code or tokens in redirect URL" };
			}

			setIsLoading(false);
			return { error: `OAuth sign-in failed (${result.type})` };
		} catch (error) {
			console.error("Error signing in with Google:", error);
			setIsLoading(false);
			return {
				error:
					error instanceof Error ? error.message : "Unknown error occurred",
			};
		}
	};

	const signInWithApple = async () => {
		setIsLoading(true);
		try {
			const nonce = Crypto.randomUUID();
			const hashedNonce = await Crypto.digestStringAsync(
				Crypto.CryptoDigestAlgorithm.SHA256,
				nonce,
			);

			const credential = await AppleAuthentication.signInAsync({
				requestedScopes: [
					AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
					AppleAuthentication.AppleAuthenticationScope.EMAIL,
				],
				nonce: hashedNonce,
			});

			const { error, data } = await supabase.auth.signInWithIdToken({
				provider: "apple",
				token: credential.identityToken!,
				nonce,
			});

			if (error) {
				console.error("Error signing in with Apple:", error);
				setIsLoading(false);
				return { error: error.message };
			}

			if (data.session) {
				setSession(data.session);
				setAuthenticated(true);
				return { error: null };
			}

			setIsLoading(false);
			return { error: null };
		} catch (error: any) {
			if (error.code === "ERR_REQUEST_CANCELED") {
				// User canceled the sign-in flow
				setIsLoading(false);
				return { error: AUTH_CANCELED };
			}
			console.error("Error signing in with Apple:", error);
			setIsLoading(false);
			return {
				error:
					error instanceof Error ? error.message : "Unknown error occurred",
			};
		}
	};

	const signOut = async () => {
		try {
			setIsLoading(true);
			setSession(null);
			const { error } = await supabase.auth.signOut();

			if (error) {
				console.error("Error signing out:", error);
				return { error: error.message };
			}

			setAuthenticated(false);
			return { error: null };
		} catch (error: any) {
			console.error(error);
			return { error: error.message };
		} finally {
			setIsLoading(false);
		}
	};

	const deleteAccount = async () => {
		// One transaction on the server: on a failure, nothing was deleted and the user stays signed in.
		// Called again after a lost answer, it finds nothing left and succeeds.
		try {
			const { error } = await supabase.rpc("delete_account");
			if (error) {
				console.error("Error deleting the account:", error);
				return {
					error: errorMessage(error, DELETE_ACCOUNT_FAILED),
				};
			}
		} catch (error) {
			console.error("Error deleting the account:", error);
			return {
				error: errorMessage(error, DELETE_ACCOUNT_FAILED),
			};
		}

		// The account is gone, its sessions with it: sign this device out (supabase-js ignores the server's
		// 404 for the session that no longer exists), then remove the stored session and clear the device
		// whatever the sign-out did, without waiting for its SIGNED_OUT
		await leaveDevice(
			{
				signOut: async () => {
					const { error } = await supabase.auth.signOut({ scope: "local" });
					if (error) throw error;
				},
				forgetSession: forgetStoredSession,
				clearDevice: clearDeviceData,
			},
			(message, error) => console.warn(message, error),
		);
		setSession(null);
		setAuthenticated(false);
		return { error: null };
	};

	useEffect(() => {
		let reported = false;
		// Launch on the stored session without waiting for supabase-js: offline, refreshing an expired
		// token takes up to 30 s of retries. The events below then confirm it or sign out.
		loadStoredSession().then((stored) => {
			if (!stored || reported) return;
			setSession(stored);
			setAuthenticated(true);
			setIsLoading(false);
			setIsReady(true);
		});

		const {
			data: { subscription },
		} = supabase.auth.onAuthStateChange(async (event, session) => {
			reported = true;
			// Handle token refresh failure
			if (event === ("TOKEN_REFRESH_FAILED" as any)) {
				setSession(null);
				setAuthenticated(false);
				// Force logout by clearing the session
				supabase.auth.signOut();
				return;
			}

			// Offline launch with an expired token: stay signed in on the stored session (the cached
			// queries and the guided session draft still work), supabase-js refreshes it later
			const offlineSession =
				!session && event === "INITIAL_SESSION"
					? await loadStoredSession()
					: null;

			if (session || offlineSession) {
				setSession(session ?? offlineSession);
				setAuthenticated(true);
			} else {
				// not logged in: drop the previous user's data, in memory and on the device
				clearDeviceData();
				setSession(null);
				setAuthenticated(false);
			}

			setIsLoading(false);
			setIsReady(true);
		});

		return () => {
			subscription?.unsubscribe();
		};
	}, []);

	useEffect(() => {
		// The root layout renders nothing until the initial session is known: keep the splash up until then
		if (isReady) {
			SplashScreen.hideAsync();
		}
	}, [isReady]);

	const authContextValue = useMemo(
		() => ({
			session,
			authenticated,
			isLoading,
			isReady,
			signUp,
			signIn,
			signInWithGoogle,
			signInWithApple,
			signOut,
			deleteAccount,
		}),
		[session, authenticated, isLoading, isReady],
	);

	return (
		<AuthContext.Provider value={authContextValue}>
			{children}
		</AuthContext.Provider>
	);
}
