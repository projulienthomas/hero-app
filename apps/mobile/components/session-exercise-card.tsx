import { ListGroup } from "heroui-native";
import {
	ChevronRightIcon,
	CheckCircleIcon,
	CircleDotIcon,
	CircleIcon,
} from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import type { SessionRow } from "@/lib/session/session-list";
import { useThemeColors } from "@/lib/theme";

const STATE_WORDS: Record<SessionRow["kind"], string> = {
	logged: "fait",
	started: "en cours dans la séance guidée",
	todo: "à faire",
};

function rowDetail(row: SessionRow): string {
	if (row.kind === "logged") return row.summary;
	if (row.kind === "started")
		return "Séries sur le téléphone · à reprendre en séance guidée";
	if (row.alternatives === 0) return row.dose;
	return `${row.dose} · ${row.alternatives} alternative${row.alternatives > 1 ? "s" : ""}`;
}

// One row of the session's exercises: done (a check and its sets), in progress in the guided session,
// or to do (an empty circle and its dose). The state is said by the icon and in words, never by the
// color alone. A logged row opens the exercise, a row to do logs it by hand, a row in progress
// resumes the guided session.
export function SessionExerciseRow(props: {
	row: SessionRow;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const row = props.row;
	const detail = rowDetail(row);
	const isNext = row.kind !== "logged" && row.isNext;
	const Icon =
		row.kind === "logged"
			? CheckCircleIcon
			: row.kind === "started"
				? CircleDotIcon
				: CircleIcon;

	return (
		<ListGroup.Item
			onPress={props.onPress}
			accessibilityRole="button"
			accessibilityLabel={[
				row.name,
				STATE_WORDS[row.kind],
				isNext ? "suivant" : null,
				detail,
			]
				.filter(Boolean)
				.join(", ")}
			accessibilityHint={
				row.kind === "logged"
					? "Ouvre l’exercice"
					: row.kind === "started"
						? "Reprend la séance guidée"
						: "Saisit cet exercice à la main"
			}
			className="active:opacity-70"
		>
			<ListGroup.ItemPrefix>
				<Icon
					size={22}
					color={row.kind === "todo" ? colors.mutedForeground : colors.brand}
				/>
			</ListGroup.ItemPrefix>
			<ListGroup.ItemContent>
				<ListGroup.ItemTitle numberOfLines={2}>{row.name}</ListGroup.ItemTitle>
				<ListGroup.ItemDescription numberOfLines={2}>
					{detail}
				</ListGroup.ItemDescription>
			</ListGroup.ItemContent>
			<ListGroup.ItemSuffix>
				<View className="flex-row items-center gap-1">
					{isNext && (
						<Text className="text-sm font-medium text-accent">Suivant</Text>
					)}
					<ChevronRightIcon size={18} color={colors.mutedForeground} />
				</View>
			</ListGroup.ItemSuffix>
		</ListGroup.Item>
	);
}

/** A movement a slot can be logged with: its own, or one of its alternatives */
export type SlotChoice = { id: string; name: string; label?: string | null };

// Before logging by hand a slot that has alternatives: which movement was done
export function SlotMovementSheet(props: {
	isOpen: boolean;
	title: string;
	choices: SlotChoice[];
	onChoose: (movementId: string) => void;
	onClose: () => void;
}) {
	const colors = useThemeColors();
	return (
		<Sheet isOpen={props.isOpen} onClose={props.onClose} title={props.title}>
			<View className="gap-2">
				<Text className="text-sm text-muted">Quel mouvement as-tu fait ?</Text>
				{props.choices.map((choice, index) => (
					<Pressable
						key={choice.id}
						onPress={() => props.onChoose(choice.id)}
						accessibilityRole="button"
						accessibilityLabel={
							index === 0 ? `${choice.name}, prévu au programme` : choice.name
						}
						className="flex-row items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 active:opacity-70"
					>
						<View className="flex-1">
							<Text className="text-base font-medium">{choice.name}</Text>
							<Text className="text-sm text-muted">
								{index === 0
									? "Prévu au programme"
									: choice.label || "Alternative"}
							</Text>
						</View>
						<ChevronRightIcon size={18} color={colors.mutedForeground} />
					</Pressable>
				))}
			</View>
		</Sheet>
	);
}
