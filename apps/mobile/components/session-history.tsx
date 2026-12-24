import { LegendList, type LegendListRef } from "@legendapp/list";
import { format, isSameYear } from "date-fns";
import { fr } from "date-fns/locale/fr";
import { useRouter } from "expo-router";
import { Separator } from "heroui-native";
import { ChevronRight, PlusCircle } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
	ActivityIndicator,
	Pressable,
	RefreshControl,
	View,
	type ScrollViewInstance,
} from "react-native";

import { Screen } from "@/components/screen";
import { SessionDayBadge } from "@/components/session-day-badge";
import { useTimerPillRoom } from "@/components/timer-pill";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/errors";
import { dayKeyOf } from "@/lib/journal/dates";
import { splitHistory, unfinishedText } from "@/lib/session/history";
import { AS_PLANNED_NOTE } from "@/lib/session/routine-done";
import { useSessionsPages } from "@/lib/queries/sessions";
import type { SessionListItem } from "@/lib/queries/types";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

// Rows enough to fill the screen, so that scrolling loads the next pages
const MIN_ROWS = 12;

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
// session not finished is marked; a finished one has no marker.
function SessionRow(props: {
	session: SessionListItem;
	today: string;
	isFirst: boolean;
	isLast: boolean;
	onPress: () => void;
}) {
	const themeColors = useThemeColors();
	const date = new Date(props.session.date_session);
	const count = props.session.logged_exercises[0]?.count ?? 0;
	const comment = props.session.comment?.trim() ?? "";
	// Noted in one tap, without a set: "0 exercice · note" would read as nothing done
	const isAsPlanned = count === 0 && comment === AS_PLANNED_NOTE;
	const hasNote = comment !== "" && !isAsPlanned;
	const content = isAsPlanned
		? AS_PLANNED_NOTE.toLocaleLowerCase("fr")
		: exerciseCount(count);
	const unfinished = unfinishedText(props.session, props.today);
	const details = [shortDate(date), content, ...(hasNote ? ["note"] : [])].join(
		" · ",
	);
	const spoken = [
		props.session.label ?? "Séance libre",
		longDate(date),
		content,
		...(hasNote ? ["avec une note"] : []),
		...(unfinished ? [unfinished.toLocaleLowerCase("fr")] : []),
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
				{unfinished && <Text className="text-sm text-muted">{unfinished}</Text>}
				<ChevronRight size={20} color={themeColors.mutedForeground} />
			</Pressable>
		</View>
	);
}

// The sessions done, newest first, loaded page by page: « Mes séances », from Progrès. A session opens
// its detail, where it is edited. The ones opened and left empty are set aside, counted at the end of
// the list, where they can be shown (to delete them).
export function SessionHistory(props: { onNewSession: () => void }) {
	const themeColors = useThemeColors();
	const router = useRouter();
	const sessionsPages = useSessionsPages();
	const pillRoom = useTimerPillRoom();
	const [refreshing, setRefreshing] = useState(false);
	const [withEmpty, setWithEmpty] = useState(false);
	// Typed as both: the list's props take the ref of a scroll view as well as its own
	const listRef = useRef<LegendListRef & ScrollViewInstance>(null);

	const today = dayKeyOf(new Date());
	const loaded = sessionsPages.data?.pages.flat() ?? [];
	const { shown, empty } = splitHistory(loaded, today);
	const sessions = withEmpty ? loaded : shown;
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

	// A page of empty sessions adds no row, and a list that does not grow never asks for the next page
	const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } =
		sessionsPages;
	const needsMore =
		sessions.length < MIN_ROWS &&
		hasNextPage &&
		!isFetchingNextPage &&
		!isError;
	useEffect(() => {
		if (needsMore) fetchNextPage();
	}, [needsMore]);

	return (
		<Screen
			scroll={false}
			// The list adjusts its insets to the safe area itself
			edges={[]}
			contentContainerClassName="px-5 pt-3"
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
				// The rows already there are drawn again when some are added: the last one's rounded corners
				extraData={sessions.length}
				keyExtractor={(item) => item.id}
				// Two lines of text and the badge, with their padding
				estimatedItemSize={80}
				// On by default, whatever its documentation says: a session just added stayed hidden above the first row
				maintainVisibleContentPosition={false}
				contentInsetAdjustmentBehavior="automatic"
				// The last session stays above the timer's pill
				contentContainerStyle={{ paddingBottom: pillRoom + 16 }}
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
						today={today}
						isFirst={index === 0}
						isLast={index === sessions.length - 1}
						onPress={() => router.push(`/session/${item.id}`)}
					/>
				)}
				ListEmptyComponent={
					hasNextPage ? null : (
						<View className="items-center gap-4 py-10">
							<Text className="text-center text-muted">
								Aucune séance faite pour l’instant.
							</Text>
							<Button onPress={props.onNewSession}>
								<Button.Icon icon={PlusCircle} />
								<Button.Label>Commencer une séance</Button.Label>
							</Button>
						</View>
					)
				}
				ListFooterComponent={
					isLoadingMore ? (
						<View className="py-4">
							<ActivityIndicator size="small" color={themeColors.primary} />
						</View>
					) : !hasNextPage && empty.length > 0 ? (
						<Button
							variant="ghost"
							size="sm"
							className="mt-3 self-center"
							onPress={() => setWithEmpty(!withEmpty)}
							accessibilityState={{ expanded: withEmpty }}
						>
							<Button.Label>
								{withEmpty
									? "Masquer les séances sans rien de noté"
									: `Voir ${empty.length > 1 ? `les ${empty.length} séances sans rien de noté` : "la séance sans rien de noté"}`}
							</Button.Label>
						</Button>
					) : null
				}
			/>
		</Screen>
	);
}
