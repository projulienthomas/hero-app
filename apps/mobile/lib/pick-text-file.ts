import { File } from "expo-file-system";

// Picking a file needs a native module that only a build made after expo-document-picker was added
// contains: an older build says so, and pasting the text stays possible
export class FilePickerUnavailableError extends Error {
	constructor() {
		super("The document picker is not available in this build");
		this.name = "FilePickerUnavailableError";
	}
}

/**
 * Opens the system's file picker (Files, iCloud Drive, other apps' providers) and reads the chosen
 * file as text, from the copy the picker leaves in the cache. null when the user cancels.
 */
export async function pickTextFile(
	types: string[],
): Promise<{ name: string; text: string } | null> {
	let DocumentPicker: typeof import("expo-document-picker");
	try {
		// Loaded when used: a build without the native module opens the screen and fails here
		DocumentPicker = await import("expo-document-picker");
	} catch {
		throw new FilePickerUnavailableError();
	}
	let result: Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>;
	try {
		result = await DocumentPicker.getDocumentAsync({
			type: types,
			copyToCacheDirectory: true,
			multiple: false,
		});
	} catch (error) {
		if (/native module|ExpoDocumentPicker/i.test(String(error))) {
			throw new FilePickerUnavailableError();
		}
		throw error;
	}
	if (result.canceled || result.assets.length === 0) return null;
	const asset = result.assets[0];
	const file = new File(asset.uri);
	const text = await file.text();
	// The picker's copy is not kept: it may be a whole export, and the cache outlives the account
	try {
		file.delete();
	} catch {
		// The system clears the cache in the end
	}
	return { name: asset.name, text };
}

// Only JSON: "text/plain" also let a CSV (a kind of plain text) be picked here
export const JSON_TYPES = ["application/json"];
export const CSV_TYPES = [
	"text/csv",
	"text/comma-separated-values",
	"text/plain",
];
