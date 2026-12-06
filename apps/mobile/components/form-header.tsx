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
 * nothing to save, and "Annuler" on the left for a creation (it goes back, through the unsaved
 * changes guard). The title is the layout's unless one is given.
 */
export function FormHeader(props: {
	title?: string;
	canSave: boolean;
	isSaving: boolean;
	onSave: () => void;
	onCancel?: () => void;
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
							isDisabled={!props.canSave}
							isPrimary
						/>
					),
				...(onCancel
					? {
							headerLeft: () => (
								<HeaderTextButton
									label="Annuler"
									onPress={onCancel}
									isDisabled={props.isSaving}
								/>
							),
						}
					: {}),
			}}
		/>
	);
}
