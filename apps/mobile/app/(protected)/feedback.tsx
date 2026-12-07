import { useRouter } from "expo-router";
import {
	Button,
	Input,
	Label,
	TextArea,
	TextField,
	useToast,
} from "heroui-native";
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { Text } from "@/components/ui/text";
import { useAuth } from "@/context/supabase-provider";
import { errorMessage } from "@/lib/errors";
import { useSendFeedback } from "@/lib/queries/feedback";

// Tags that start a line of the message, so a feedback says what it is about
const TAGS = ["Bug", "Idée", "Séance", "Design"];

// Presented as a form sheet (see the protected layout): a subject and a message sent to the team
export default function FeedbackScreen() {
	const { session } = useAuth();
	const router = useRouter();
	const sendFeedback = useSendFeedback();
	const { toast } = useToast();
	const [subject, setSubject] = useState("");
	const [message, setMessage] = useState("");
	const [error, setError] = useState<string | null>(null);
	const isSending = sendFeedback.isPending;

	const addTag = (tag: string) => {
		const line = `• ${tag} : `;
		setMessage(message.length === 0 ? line : `${message}\n${line}`);
	};

	const submit = () => {
		setError(null);
		if (!subject.trim() || !message.trim()) {
			setError("Remplis le sujet et le message.");
			return;
		}
		if (!session || isSending) return;

		sendFeedback.mutate(
			{
				ownerId: session.user.id,
				subject: subject.trim(),
				message: message.trim(),
			},
			{
				onSuccess: () => {
					router.back();
					toast.show({
						variant: "success",
						label: "Feedback envoyé",
						description: "Merci pour ta contribution.",
					});
				},
				// The draft is kept so the user can retry
				onError: (mutationError) =>
					setError(
						errorMessage(mutationError, "Impossible d’envoyer le feedback."),
					),
			},
		);
	};

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="gap-5 p-4 pb-16"
			keyboardShouldPersistTaps="handled"
			automaticallyAdjustKeyboardInsets
		>
			<View className="flex-row items-center justify-between gap-2">
				<Button variant="ghost" size="sm" onPress={() => router.back()}>
					<Button.Label>Annuler</Button.Label>
				</Button>
				<Text className="text-base font-semibold">Feedback</Text>
				<Button size="sm" onPress={submit} isDisabled={isSending}>
					<Button.Label>{isSending ? "Envoi…" : "Envoyer"}</Button.Label>
				</Button>
			</View>

			{/* Under the header, where the keyboard never covers it */}
			{error && <Text className="text-sm text-danger">{error}</Text>}

			<Text className="text-sm text-muted">
				Un bug, une idée, une remarque sur l’application : dis-nous tout.
			</Text>

			<TextField isRequired>
				<Label>Sujet</Label>
				<Input
					placeholder="En quelques mots"
					value={subject}
					onChangeText={setSubject}
					returnKeyType="next"
				/>
			</TextField>

			<TextField isRequired>
				<Label>Message</Label>
				<TextArea
					placeholder="Décris ce que tu as vu ou ce qui te manque"
					value={message}
					onChangeText={setMessage}
				/>
			</TextField>

			<View className="flex-row flex-wrap gap-2">
				{TAGS.map((tag) => (
					<Button
						key={tag}
						variant="secondary"
						size="sm"
						onPress={() => addTag(tag)}
					>
						<Button.Label>{`+ ${tag}`}</Button.Label>
					</Button>
				))}
			</View>
		</ScrollView>
	);
}
