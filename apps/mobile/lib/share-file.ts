import { Directory, File, Paths } from "expo-file-system";

// The share sheet needs a native module that only a build made after expo-sharing was added contains
export class SharingUnavailableError extends Error {
	constructor() {
		super("Sharing is not available in this build");
		this.name = "SharingUnavailableError";
	}
}

/**
 * Writes a text as a real file in the cache directory and opens the share sheet on it (save to
 * Files, send, open in another app). The cache is the system's to clear; the same name is overwritten.
 */
export async function shareTextFile(input: {
	name: string;
	content: string;
	mimeType: string;
	/** iOS uniform type identifier of the file */
	uti: string;
	title: string;
}) {
	let Sharing: typeof import("expo-sharing");
	try {
		// Loaded when used: a build without the native module opens the screen and fails here
		Sharing = await import("expo-sharing");
		if (!(await Sharing.isAvailableAsync()))
			throw new SharingUnavailableError();
	} catch {
		throw new SharingUnavailableError();
	}
	const file = new File(Paths.cache, input.name);
	file.create({ overwrite: true });
	await file.write(input.content);
	await Sharing.shareAsync(file.uri, {
		mimeType: input.mimeType,
		UTI: input.uti,
		dialogTitle: input.title,
	});
}

// The files the export writes (lib/journal/export.ts exportFileName)
const EXPORT_FILE = /^hero-app-(donnees|journal)-.*\.(json|csv)$/;

/**
 * Deletes the export files left in the cache: they hold the whole account. To call when the user
 * signs out or deletes their account. Never throws.
 */
export function clearExportFiles() {
	try {
		for (const entry of new Directory(Paths.cache).list()) {
			if (entry instanceof File && EXPORT_FILE.test(entry.name)) entry.delete();
		}
	} catch (error) {
		console.warn("Export files:", error);
	}
}
