import { ConfigContext, ExpoConfig } from "expo/config";
import {
	ConfigPlugin,
	withAppDelegate,
	withEntitlementsPlist,
	withInfoPlist,
} from "expo/config-plugins";

// expo-notifications declares the push entitlement; the app only schedules local notifications (end of
// rest, reminders), which need none. Without it, a free Apple development profile can sign the app.
const withoutPushEntitlement: ConfigPlugin = (config) =>
	withEntitlementsPlist(config, (mod) => {
		delete mod.modResults["aps-environment"];
		return mod;
	});

// An app built with the iOS 27 SDK is killed at launch unless it adopts the scene life cycle. Expo ships
// the scene delegate, but its template still creates the window in the app delegate: declare the scene
// and let its delegate create the window and start React Native.
const WINDOW_SETUP =
	/\n#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\([^\n]*\n\s*factory\.startReactNative\([\s\S]*?\n#endif\n/;
const APP_DELEGATE = "class AppDelegate: ExpoAppDelegate {";

const withSceneLifecycle: ConfigPlugin = (config) =>
	withAppDelegate(
		withInfoPlist(config, (mod) => {
			mod.modResults.UIApplicationSceneManifest = {
				UIApplicationSupportsMultipleScenes: false,
				UISceneConfigurations: {
					UIWindowSceneSessionRoleApplication: [
						{
							UISceneConfigurationName: "Default Configuration",
							UISceneDelegateClassName: "EXExpoAppSceneDelegate",
						},
					],
				},
			};
			return mod;
		}),
		(mod) => {
			const source = mod.modResults.contents;
			if (source.includes("ExpoReactNativeFactoryProvider")) return mod;
			if (!source.includes(APP_DELEGATE) || !WINDOW_SETUP.test(source)) {
				throw new Error(
					"withSceneLifecycle: the generated AppDelegate has changed, update the plugin",
				);
			}
			mod.modResults.contents = source
				.replace(
					APP_DELEGATE,
					"class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {",
				)
				.replace(WINDOW_SETUP, "");
			return mod;
		},
	);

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
		EXPO_ROUTER_APP_ROOT: "./app",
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
		bundleIdentifier: "com.doncarlos.heroapp-mobile",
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
		[
			"expo-splash-screen",
			{
				image: "./assets/splash.png",
				resizeMode: "cover",
				backgroundColor: "#ffffff",
				dark: {
					image: "./assets/splash-dark.png",
					backgroundColor: "#000000",
				},
			},
		],
	],
});

export default (context: ConfigContext): ExpoConfig =>
	withSceneLifecycle(withoutPushEntitlement(appConfig(context)));
