import { FieldError } from "heroui-native";

// The problem of one field, under it: HeroUI's field error, hidden when there is none
export function FormError(props: {
	message: string | null | undefined;
	className?: string;
}) {
	return (
		<FieldError isInvalid={Boolean(props.message)} className={props.className}>
			{props.message ?? ""}
		</FieldError>
	);
}
