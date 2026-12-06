import { LegendList, type LegendListRef } from "@legendapp/list";
import { Stack, useRouter, useScrollToTop } from "expo-router";
import { MessageSquareText } from "lucide-react-native";
import React, { useRef, useState } from "react";
import {
	ActivityIndicator,
	RefreshControl,
	TouchableOpacity,
	View,
	type ScrollViewInstance,
} from "react-native";

import {
	NewSessionHeaderButton,
	NewSessionSheet,
} from "@/components/new-session-button";
import { Screen } from "@/components/screen";
import { useTimerPillRoom } from "@/components/timer-pill";
import { Text } from "@/components/ui/text";
import { TypeSessionBadge } from "@/components/ui/type-session-badge";
import { errorMessage } from "@/lib/errors";
import { useSessionsPages } from "@/lib/queries/sessions";
import { useThemeColors } from "@/lib/theme";

// The sessions, newest first, loaded page by page. "+" in the header starts a new one.
export default function Sessions() {
	const themeColors = useThemeColors();
	const router = useRouter();
	const sessionsPages = useSessionsPages();
	const pillRoom = useTimerPillRoom();
	const [refreshing, setRefreshing] = useState(false);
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

	const handleSessionPress = (sessionId: string) => {
		router.push(`/session/${sessionId}`);
	};

	// A second tap on the Séances tab scrolls the list back to the top
	useScrollToTop(listRef);

	return (
		<>
			<Stack.Screen
				options={{
					headerRight: () => (
						<NewSessionHeaderButton onPress={() => setIsSheetOpen(true)} />
					),
				}}
			/>
			{/* The list scrolls by itself; the native tab bar leaves room for itself at the bottom */}
			<Screen
				scroll={false}
				edges={[]}
				contentContainerClassName="px-4"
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
					estimatedItemSize={60}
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
					renderItem={({ item }) => (
						<TouchableOpacity
							className="flex-row items-center px-2 py-2 border-b border-border w-full"
							onPress={() => handleSessionPress(item.id)}
						>
							<View
								className={`h-3 w-3 rounded-full mr-3 ${
									item.is_done ? "bg-success" : "bg-warning"
								}`}
							/>
							<Text className="mr-3 text-foreground">
								<MessageSquareText
									color={themeColors.foreground}
									opacity={!item.comment ? 0.3 : 1}
								/>
							</Text>
							<Text className="mr-3 text-foreground">
								{new Date(item.date_session).toLocaleDateString("fr-FR")}
							</Text>
							<TypeSessionBadge label={item.label} />
							<Text className="text-center mr-3 text-foreground">
								{item.logged_exercises[0]?.count ?? 0}
							</Text>
						</TouchableOpacity>
					)}
					ListEmptyComponent={
						<Text className="text-center text-foreground py-6">
							Aucune séance pour le moment.
						</Text>
					}
					ListFooterComponent={
						isLoadingMore ? (
							<View className="py-4">
								<ActivityIndicator size="small" color={themeColors.primary} />
							</View>
						) : null
					}
				/>
			</Screen>
			<NewSessionSheet
				isOpen={isSheetOpen}
				onClose={() => setIsSheetOpen(false)}
			/>
		</>
	);
}
