import { View } from "react-native";

import { Text } from "@/components/ui/text";
import { noteBlocks } from "@/lib/note-blocks";
import { cn } from "@/lib/utils";

// A long note laid out lightly: its « Titre : » lines as section titles, its « - » lines as a list, the
// rest as paragraphs (lib/note-blocks.ts)
export function NoteText(props: { text: string | null; className?: string }) {
	const blocks = noteBlocks(props.text);
	if (blocks.length === 0) return null;
	return (
		<View className={cn("gap-1.5", props.className)}>
			{blocks.map((block, index) => {
				if (block.kind === "title")
					return (
						<Text
							key={index}
							className={cn("font-semibold", index > 0 && "mt-2")}
							accessibilityRole="header"
						>
							{block.text}
						</Text>
					);
				if (block.kind === "list")
					return (
						<View key={index} className="gap-1">
							{block.items.map((item, i) => (
								<View key={i} className="flex-row gap-2">
									<Text className="text-muted">•</Text>
									<Text className="flex-1">{item}</Text>
								</View>
							))}
						</View>
					);
				return <Text key={index}>{block.text}</Text>;
			})}
		</View>
	);
}
