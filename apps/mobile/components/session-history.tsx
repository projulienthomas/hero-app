import { LegendList, type LegendListRef } from "@legendapp/list";
import { format, isSameYear } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { useRouter, useScrollToTop } from "expo-router";
import { Button, Separator } from "heroui-native";
import { ChevronRight, PlusCircle } from "lucide-react-native";
import { useRef, useState } from "react";
import {
	ActivityIndicator,
	Pressable,
	RefreshControl,
	View,
	type ScrollViewInstance,
	type ViewProps,
} from "react-native";

import { NewSessionSheet } from "@/components/new-session-button";
import { Screen } from "@/components/screen";
import { SessionDayBadge } from "@/components/session-day-badge";
import { useTimerPillRoom } from "@/components/timer-pill";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { useSessionsPages } from "@/lib/queries/sessions";
import type { SessionListItem } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// « lun. 7 déc. », the year only when it is not this one: « lun. 7 déc. 2025 »
function shortDate(date: Date) {
	const pattern = isSameYear(date, new Date()) ? "EEE d MMM" : "EEE d MMM yyyy";
	return format(date, pattern, { locale: fr });
}

// The same date in words, for VoiceOver: « lundi 7 décembre »
function longDate(date: Date) {
	const pattern = isSameYear(date, new Date())
		? "EEEE d MMMM"
		: "EEEE d MMMM yyyy";
	return format(date, pattern, { locale: fr });
}

function exerciseCount(count: number) {
	return `${count} exercice${count > 1 ? "s" : ""}`;
}

// One session: its day's name, then its date, how many exercises and whether it has a note. Only a
// session not finished is marked, « En cours »; a finished one has no marker.
function SessionRow(props: {
	session: SessionListItem;
	isFirst: boolean;
	isLast: boolean;
	onPress: () => void;
}) {
	const themeColors = useThemeColors();
	const date = new Date(props.session.date_session);
	const count = props.session.logged_exercises[0]?.count ?? 0;
	const hasNote = Boolean(props.session.comment?.trim());
	const details = [
		shortDate(date),
		exerciseCount(count),
		...(hasNote ? ["note"] : []),
	].join(" · ");
	const spoken = [
		props.session.label ?? "Séance libre",
		longDate(date),
		exerciseCount(count),
		...(hasNote ? ["avec une note"] : []),
		...(props.session.is_done ? [] : ["en cours"]),
	].join(", ");

	return (
		<View
			className={cn(
				"bg-surface",
				props.isFirst && "rounded-t-card",
				props.isLast && "rounded-b-card",
			)}
		>
			{!props.isFirst && <Separator className="mx-4" />}
			<Pressable
				onPress={props.onPress}
				accessibilityRole="button"
				accessibilityLabel={spoken}
				accessibilityHint="Ouvre la séance"
				className="min-h-14 flex-row items-center gap-3 p-4 active:opacity-70"
			>
				<View className="flex-1 items-start gap-1">
					<SessionDayBadge label={props.session.label} />
					<Text className="text-sm text-muted">{details}</Text>
				</View>
				{!props.session.is_done && (
					<View className="rounded-full bg-warning-soft px-3 py-1">
						<Text className="text-xs font-medium text-foreground">
							En cours
						</Text>
					</View>
				)}
				<ChevronRight size={20} color={themeColors.mutedForeground} />
			</Pressable>
		</View>
	);
}

// The sessions done, newest first, loaded page by page: the « Séances » view of the Progrès tab. A
// session opens its detail, where it is edited. `header` stays above the list (the view picker).
export function SessionHistory(props: { header: ViewProps["children"] }) {
	const themeColors = useThemeColors();
	const router = useRouter();
	const sessionsPages = useSessionsPages();
	const pillRoom = useTimerPillRoom();
	const [refreshing, setRefreshing] = useState(false);
	// The sheet of the empty state's button; the header's "+" opens the tab's own
	const [isSheetOpen, setIsSheetOpen] = useState(false);
	// Typed as both: the list's props take the ref of a scroll view as well as its own
	const listRef = useRef<LegendListRef & ScrollViewInstance>(null);

	const sessions = sessionsPages.data?.pages.flat() ?? [];
	const isLoadingMore = sessionsPages.isFetchingNextPage;

	const onRefresh = async () => {
		setRefreshing(true);
		await sessionsPages.refetch();
		setRefreshing(false);
	};

	const loadMore = () => {
		if (sessionsPages.hasNextPage && !sessionsPages.isFetchingNextPage) {
			sessionsPages.fetchNextPage();
		}
	};

	// A second tap on the Progrès tab scrolls the list back to the top
	useScrollToTop(listRef);

	return (
		// The list scrolls by itself; the native tab bar leaves room for itself at the bottom
		<Screen
			scroll={false}
			edges={[]}
			contentContainerClassName="px-5"
			header={props.header}
			state={{
				isLoading: sessionsPages.isLoading,
				error:
					!sessionsPages.data &&
					errorMessage(
						sessionsPages.error,
						"Impossible de charger les séances.",
					),
				onRetry: () => sessionsPages.refetch(),
			}}
		>
			<LegendList
				ref={listRef}
				data={sessions}
				keyExtractor={(item) => item.id}
				// Two lines of text and the badge, with their padding
				estimatedItemSize={80}
				contentInsetAdjustmentBehavior="automatic"
				// The last session stays above the timer's pill
				contentContainerStyle={{ paddingBottom: pillRoom }}
				onEndReached={loadMore}
				onEndReachedThreshold={0.5}
				refreshControl={
					<RefreshControl
						refreshing={refreshing}
						onRefresh={onRefresh}
						tintColor={themeColors.mutedForeground}
						colors={[themeColors.mutedForeground]}
					/>
				}
				renderItem={({ item, index }) => (
					<SessionRow
						session={item}
						isFirst={index === 0}
						isLast={index === sessions.length - 1}
						onPress={() => router.push(`/session/${item.id}`)}
					/>
				)}
				ListEmptyComponent={
					<View className="items-center gap-4 py-10">
						<Text className="text-center text-muted">
							Aucune séance pour le moment.
						</Text>
						<Button onPress={() => setIsSheetOpen(true)}>
							<PlusCircle size={18} color={themeColors.accentForeground} />
							<Button.Label>Nouvelle séance</Button.Label>
						</Button>
					</View>
				}
				ListFooterComponent={
					isLoadingMore ? (
						<View className="py-4">
							<ActivityIndicator size="small" color={themeColors.primary} />
						</View>
					) : null
				}
			/>
			<NewSessionSheet
				isOpen={isSheetOpen}
				onClose={() => setIsSheetOpen(false)}
			/>
		</Screen>
	);
}
