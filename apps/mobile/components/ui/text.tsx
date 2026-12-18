import { Text as RNText, type TextProps } from "react-native";

import { cn } from "@/lib/utils";

// font-normal: Inter by default; a weight class in props.className replaces it
function Text(props: TextProps) {
	return (
		<RNText
			{...props}
			className={cn("font-normal text-foreground", props.className)}
		/>
	);
}

export { Text };
