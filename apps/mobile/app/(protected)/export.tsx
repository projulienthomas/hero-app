import { FileJson, FileSpreadsheet } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { CopyForClaude } from "@/components/copy-for-claude";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { buildJournalCsv } from "@/lib/journal/csv";
import { dayKeyOf } from "@/lib/journal/dates";
import { buildExport, exportFileName } from "@/lib/journal/export";
import { useExportRows } from "@/lib/queries/export";
import { shareTextFile, SharingUnavailableError } from "@/lib/share-file";
import { useThemeColors } from "@/lib/theme";

type Format = "json" | "csv";

// Export of the user's data as real files, handed to the share sheet: a complete JSON written to be
// read by a person or a language model, and the journal as a CSV for a spreadsheet.
export default function Export() {
	const themeColors = useThemeColors();
	const exportRows = useExportRows();
	const [busy, setBusy] = useState<Format | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [done, setDone] = useState<string | null>(null);

	const run = async (format: Format) => {
		if (busy) return;
		setBusy(format);
		setFailure(null);
		setDone(null);
		try {
			const now = new Date();
			const day = dayKeyOf(now);
			const rows = await exportRows.mutateAsync(
				format === "json" ? "all" : "journal",
			);
			if (format === "json") {
				const data = buildExport({ ...rows, exportedAt: now });
				await shareTextFile({
					name: exportFileName(day, "donnees"),
					content: JSON.stringify(data, null, 2),
					mimeType: "application/json",
					uti: "public.json",
					title: "Exporter mes données",
				});
				setDone(
					`${data.journal.length} jour${data.journal.length > 1 ? "s" : ""} de journal, ${data.sessions.length} séance${data.sessions.length > 1 ? "s" : ""}, ${data.programs.length} programme${data.programs.length > 1 ? "s" : ""}, ${data.pathways.length} parcours.`,
				);
			} else {
				await shareTextFile({
					name: exportFileName(day, "journal"),
					content: buildJournalCsv(rows.indicators, rows.entries),
					mimeType: "text/csv",
					uti: "public.comma-separated-values-text",
					title: "Exporter mon journal",
				});
				setDone(
					`${rows.indicators.length} mesure${rows.indicators.length > 1 ? "s" : ""}, ${rows.entries.length} valeur${rows.entries.length > 1 ? "s" : ""}.`,
				);
			}
		} catch (error) {
			setFailure(
				error instanceof SharingUnavailableError
					? "Le partage de fichiers n’est pas disponible dans cette version de l’app. Mets-la à jour, puis réessaie."
					: errorMessage(error, "Impossible de préparer l’export."),
			);
		} finally {
			setBusy(null);
		}
	};

	return (
		<Screen contentContainerClassName="gap-4">
			<Text>
				Tes données t’appartiennent. Le fichier est créé sur ton téléphone, puis
				tu choisis où l’enregistrer ou à qui l’envoyer.
			</Text>

			<View className="gap-3 rounded-card bg-surface p-4">
				<View className="flex-row items-center gap-3">
					<FileJson
						size={28}
						strokeWidth={1.3}
						color={themeColors.foreground}
					/>
					<Text className="flex-1 text-lg font-semibold">
						Toutes mes données (JSON)
					</Text>
				</View>
				<Text className="text-sm text-muted">
					Programmes, séances et journal dans un seul fichier, à garder, à
					donner à un assistant ou à réimporter dans l’app. Seuls tes rappels
					n’y sont pas.
				</Text>
				<Button
					variant="secondary"
					onPress={() => run("json")}
					isDisabled={busy !== null && busy !== "json"}
					isPending={busy === "json"}
				>
					<Button.Label>Exporter en JSON</Button.Label>
				</Button>
			</View>

			<View className="gap-3 rounded-card bg-surface p-4">
				<View className="flex-row items-center gap-3">
					<FileSpreadsheet
						size={28}
						strokeWidth={1.3}
						color={themeColors.foreground}
					/>
					<Text className="flex-1 text-lg font-semibold">
						Mon journal (CSV)
					</Text>
				</View>
				<Text className="text-sm text-muted">
					Une ligne par jour, une colonne par indicateur, pour un tableur.
				</Text>
				<Button
					variant="secondary"
					onPress={() => run("csv")}
					isDisabled={busy !== null && busy !== "csv"}
					isPending={busy === "csv"}
				>
					<Button.Label>Exporter en CSV</Button.Label>
				</Button>
			</View>

			<CopyForClaude />

			{failure && (
				<Text className="text-center text-danger" accessibilityRole="alert">
					{failure}
				</Text>
			)}
			{done && (
				<Text className="text-center text-sm text-muted">
					Fichier prêt : {done}
				</Text>
			)}
		</Screen>
	);
}
