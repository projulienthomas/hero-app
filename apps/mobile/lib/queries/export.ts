import { useMutation } from "@tanstack/react-query";

import { supabase } from "@/config/supabase";

import { fetchExportRows, type ExportScope } from "./export-rows";

export type { ExportRows, ExportScope } from "./export-rows";

// Reads the user's data for an export. A mutation: it runs when asked and is never cached.
export function useExportRows() {
	return useMutation({
		mutationFn: (scope: ExportScope) => fetchExportRows(supabase, scope),
	});
}
