import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/**
 * A section's title above its card: small capitals in grey, the style of the home screen and of Mon
 * plan (SectionLabel in home-section.tsx, which adds a link on the right), for the other screens.
 */
export function SectionTitle(props: { title: string; className?: string }) {
	return (
		<Text
			className={cn(
				"px-1 text-xs font-medium uppercase tracking-[0.5px] text-muted",
				props.className,
			)}
			accessibilityRole="header"
		>
			{props.title}
		</Text>
	);
}
