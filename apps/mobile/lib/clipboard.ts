// Copying a text to the clipboard (expo-clipboard). A build made before the native module was added
// opens the share sheet on the text instead, which offers « Copier » too.
import { requireOptionalNativeModule } from "expo";
import { Share } from "react-native";

/** Whether this build holds the clipboard's native module */
export function hasClipboard(): boolean {
	return requireOptionalNativeModule("ExpoClipboard") !== null;
}

/** "copied" once the text is in the clipboard, "shared" when the share sheet was opened instead */
export async function copyText(text: string): Promise<"copied" | "shared"> {
	if (hasClipboard()) {
		// Loaded when used: requiring it without its native module throws
		const Clipboard = await import("expo-clipboard");
		await Clipboard.setStringAsync(text);
		return "copied";
	}
	await Share.share({ message: text });
	return "shared";
}
