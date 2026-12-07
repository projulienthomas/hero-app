import { Stack } from "expo-router";
import { ActivityIndicator, Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

function HeaderTextButton(props: {
	label: string;
	onPress: () => void;
	isDisabled?: boolean;
	isPrimary?: boolean;
}) {
	return (
		<Pressable
			onPress={props.onPress}
			disabled={props.isDisabled}
			accessibilityRole="button"
			accessibilityState={{ disabled: Boolean(props.isDisabled) }}
			hitSlop={8}
			className="px-1"
		>
			<Text
				className={cn(
					"text-base",
					props.isPrimary && "font-semibold",
					props.isDisabled
						? "text-muted opacity-60"
						: props.isPrimary
							? "text-accent"
							: "text-foreground",
				)}
			>
				{props.label}
			</Text>
		</Pressable>
	);
}

/**
 * The header actions of an edit form: "Enregistrer" on the right, off while saving or when there is
 * nothing to save, and "Annuler" on the left. A form opened as a modal has no back arrow, so it
 * always passes onCancel, for a creation as for an edit: it goes back, through the unsaved changes
 * guard. A form pushed onto the stack (the program) keeps its back arrow and leaves onCancel out.
 * The title is the layout's unless one is given.
 */
export function FormHeader(props: {
	title?: string;
	canSave: boolean;
	isSaving: boolean;
	onSave: () => void;
	onCancel?: () => void;
	/** Both actions off while something else runs (the account being deleted) */
	isDisabled?: boolean;
}) {
	const colors = useThemeColors();
	const onCancel = props.onCancel;

	return (
		<Stack.Screen
			options={{
				...(props.title === undefined ? {} : { headerTitle: props.title }),
				headerRight: () =>
					props.isSaving ? (
						<ActivityIndicator color={colors.mutedForeground} />
					) : (
						<HeaderTextButton
							label="Enregistrer"
							onPress={props.onSave}
							isDisabled={!props.canSave || props.isDisabled}
							isPrimary
						/>
					),
				...(onCancel
					? {
							headerLeft: () => (
								<HeaderTextButton
									label="Annuler"
									onPress={onCancel}
									isDisabled={props.isSaving || props.isDisabled}
								/>
							),
						}
					: {}),
			}}
		/>
	);
}

/**
 * The header of a modal while it has no form to show (loading, not found, read only): "Fermer" on the
 * left, since a modal has no back arrow, and nothing on the right.
 */
export function CloseHeader(props: { onClose: () => void }) {
	return (
		<Stack.Screen
			options={{
				headerLeft: () => (
					<HeaderTextButton label="Fermer" onPress={props.onClose} />
				),
				headerRight: () => null,
			}}
		/>
	);
}

/** The header of a screen that is consulted: « Modifier » on the right opens its edit form (a modal) */
export function EditHeader(props: {
	onEdit: () => void;
	isDisabled?: boolean;
}) {
	return (
		<Stack.Screen
			options={{
				headerRight: () => (
					<HeaderTextButton
						label="Modifier"
						onPress={props.onEdit}
						isDisabled={props.isDisabled}
					/>
				),
			}}
		/>
	);
}
