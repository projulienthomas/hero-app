import { ConfigContext, ExpoConfig } from "expo/config";
import { ConfigPlugin, withEntitlementsPlist } from "expo/config-plugins";

// expo-notifications declares the push entitlement; the app only schedules local notifications (end of
// rest, reminders), which need none. Without it, a free Apple development profile can sign the app.
const withoutPushEntitlement: ConfigPlugin = (config) =>
	withEntitlementsPlist(config, (mod) => {
		delete mod.modResults["aps-environment"];
		return mod;
	});

const BUNDLE_IDENTIFIER = "com.doncarlos.heroapp-mobile";

const appConfig = ({ config }: ConfigContext): ExpoConfig => ({
	...config,
	name: "Hero App",
	slug: "hero-app",
	scheme: "hero-app",
	version: "2.0.0",
	orientation: "portrait",
	icon: "./assets/icon.png",
	userInterfaceStyle: "automatic",
	assetBundlePatterns: ["**/*"],
	extra: {
		...(config as any)?.expo?.extra,
		eas: { projectId: "1371c346-ed81-4421-832c-0d023859973d" },
	},
	ios: {
		supportsTablet: true,
		usesAppleSignIn: true,
		config: {
			usesNonExemptEncryption: false,
		},
		icon: {
			dark: "./assets/icon-dark.png",
			light: "./assets/icon.png",
		},
		bundleIdentifier: BUNDLE_IDENTIFIER,
		entitlements: {
			"com.apple.developer.applesignin": ["Default"],
		},
	},
	android: {
		adaptiveIcon: {
			foregroundImage: "./assets/adaptive-icon.png",
		},
		package: "com.doncarlos.heroapp",
	},
	experiments: {
		typedRoutes: true,
	},
	plugins: [
		"expo-router",
		"expo-secure-store",
		"expo-apple-authentication",
		// Local notifications only (end of rest, reminders): no push
		"expo-notifications",
		// Inter 4 (rsms/inter, SIL OFL 1.1, license next to the files), embedded in the binary: no
		// loading at launch. One face per weight, each reached by its PostScript name (the file name)
		// through the --font-* variables of global.css.
		[
			"expo-font",
			{
				fonts: [
					"./assets/fonts/Inter-Regular.ttf",
					"./assets/fonts/Inter-Medium.ttf",
					"./assets/fonts/Inter-SemiBold.ttf",
					"./assets/fonts/Inter-Bold.ttf",
				],
			},
		],
		[
			"expo-splash-screen",
			{
				image: "./assets/splash.png",
				resizeMode: "cover",
				// The app's background (global.css), so the first screen follows without a change of tint
				backgroundColor: "#F3F4F5",
				dark: {
					image: "./assets/splash-dark.png",
					backgroundColor: "#0C0C0D",
				},
			},
		],
		// The countdown's Live Activity (ADR-0008): a widget extension target and an App Group shared
		// with the app, updated locally only (no push, so no aps-environment). Android is not enabled.
		[
			"expo-widgets",
			{
				bundleIdentifier: `${BUNDLE_IDENTIFIER}.widgets`,
				groupIdentifier: `group.${BUNDLE_IDENTIFIER}`,
				enablePushNotifications: false,
			},
		],
	],
});

export default (context: ConfigContext): ExpoConfig =>
	withoutPushEntitlement(appConfig(context));
