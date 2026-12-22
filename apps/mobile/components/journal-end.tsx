import { Check } from "lucide-react-native";
import { View, type ViewProps } from "react-native";

import { JournalLinkRow } from "@/components/journal-links";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { JournalMoment, JournalSection } from "@/lib/journal/questions";
import { useThemeColors } from "@/lib/theme";

const plural = (count: number, one: string, many: string) =>
	`${count} ${count > 1 ? many : one}`;

type Offer = { section: JournalSection; label: string; detail?: string };

/**
 * The end of a run of questions: it says so, then « Terminer ». Under it, what the user may still do,
 * never as something missing.
 */
export function JournalEnd(props: {
	isToday: boolean;
	isThisWeek: boolean;
	/** What was just asked: the day, or one of its two moments */
	section: JournalMoment;
	/** Of that section */
	noted: number;
	skipped: number;
	/** Questions left in the other moment */
	otherLeft: number;
	/** The evening asks something only once a session is done */
	awaitsSession: boolean;
	weekLeft: number;
	checksLeft: number;
	onStart: (section: JournalSection) => void;
	onClose: () => void;
	/** The folded details, right under the end */
	children?: ViewProps["children"];
}) {
	const colors = useThemeColors();
	const isMorning = props.section === "morning";
	const isMoment = props.section !== "day";
	const isPartial = isMoment && (props.otherLeft > 0 || props.awaitsSession);
	const isEmpty = props.noted + props.skipped === 0;
	const title = isPartial
		? isEmpty
			? `Rien à noter ${isMorning ? "ce matin" : "ce soir"}`
			: `C’est noté pour ${isMorning ? "ce matin" : "ce soir"}`
		: `${isEmpty ? "Rien à noter" : "C’est fini"} ${
				props.isToday
					? isEmpty
						? "aujourd’hui"
						: "pour aujourd’hui"
					: isEmpty
						? "ce jour-là"
						: "pour ce jour-là"
			}`;

	const offers: Offer[] = [];
	if (props.skipped > 0) {
		offers.push({
			section: props.section,
			label: "Revenir aux questions passées",
		});
	}
	if (isMoment && props.otherLeft > 0) {
		offers.push({
			section: isMorning ? "evening" : "morning",
			label: isMorning ? "Noter le soir" : "Noter le matin",
			detail: plural(props.otherLeft, "question", "questions"),
		});
	}
	if (props.weekLeft > 0) {
		offers.push({
			section: "week",
			label: props.isThisWeek ? "Noter la semaine" : "Noter cette semaine-là",
			detail: `${plural(props.weekLeft, "question", "questions")}, une fois par semaine`,
		});
	}
	if (props.checksLeft > 0) {
		offers.push({
			section: "checks",
			label: "Noter une mesure",
			detail: `${plural(props.checksLeft, "question", "questions")} de temps en temps`,
		});
	}

	return (
		<View className="gap-6 pt-4">
			<View className="items-center gap-3" accessible>
				<View className="h-16 w-16 items-center justify-center rounded-full bg-accent">
					<Check size={32} color={colors.accentForeground} strokeWidth={3} />
				</View>
				<Text
					className="text-center text-2xl font-semibold"
					accessibilityRole="header"
				>
					{title}
				</Text>
				{!isEmpty && (
					<Text className="text-center text-muted">
						{plural(props.noted, "réponse notée", "réponses notées")}
						{props.skipped > 0
							? `, ${plural(props.skipped, "question passée", "questions passées")}`
							: ""}
						.
					</Text>
				)}
				{props.awaitsSession && (
					<Text className="text-center text-sm text-muted">
						D’autres questions viendront si tu fais une séance.
					</Text>
				)}
			</View>

			<Button onPress={props.onClose}>
				<Button.Label>Terminer</Button.Label>
			</Button>

			{props.children}

			{offers.length > 0 && (
				<View className="rounded-card bg-surface px-4">
					{offers.map((offer, index) => (
						<JournalLinkRow
							key={offer.section + offer.label}
							label={offer.label}
							detail={offer.detail}
							isFirst={index === 0}
							onPress={() => props.onStart(offer.section)}
						/>
					))}
				</View>
			)}
		</View>
	);
}
