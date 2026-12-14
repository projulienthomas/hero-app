import { Host, Switch } from "@expo/ui";
import { Button } from "heroui-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/ui/text";
import {
	editableLayout,
	layoutList,
	moveWidget,
	widgetOf,
	type DashboardContext,
	type HomeLayout,
	type WidgetId,
} from "@/lib/dashboard/registry";
import { useHomeLayout, useSaveHomeLayout } from "@/lib/queries/home-layout";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

function MoveButton(props: {
	direction: "up" | "down";
	label: string;
	isDisabled: boolean;
	onPress: () => void;
}) {
	const colors = useThemeColors();
	const Icon = props.direction === "up" ? ChevronUp : ChevronDown;
	return (
		<Pressable
			onPress={props.onPress}
			disabled={props.isDisabled}
			accessibilityRole="button"
			accessibilityLabel={props.label}
			accessibilityState={{ disabled: props.isDisabled }}
			hitSlop={6}
			className={cn(
				"h-8 w-8 items-center justify-center rounded-full bg-default active:opacity-70",
				props.isDisabled && "opacity-30",
			)}
		>
			<Icon size={16} color={colors.foreground} />
		</Pressable>
	);
}

// « Personnaliser l’accueil »: show or hide each widget of the home screen and move it up or down.
// The main action and the watch rules that hold stay on top. Kept on the device, for this account.
export function HomeLayoutSheet(props: {
	isOpen: boolean;
	onClose: () => void;
	ctx: DashboardContext;
}) {
	const layoutQuery = useHomeLayout();
	const save = useSaveHomeLayout();
	const layout = editableLayout(
		props.ctx,
		layoutQuery.data ?? { order: null, hidden: [] },
	);
	// The widgets that can be arranged now: the main action of the moment is left out, and keeps its
	// saved place for when it is no longer the main one
	const order = layoutList(props.ctx, layout);
	const withSaved = (ids: WidgetId[]) => [
		...ids,
		...(layout.order ?? []).filter((id) => !ids.includes(id)),
	];

	const update = (next: HomeLayout) => save.mutate(next);
	const move = (id: WidgetId, direction: -1 | 1) =>
		update({ ...layout, order: withSaved(moveWidget(order, id, direction)) });
	const toggle = (id: WidgetId, shown: boolean) =>
		update({
			order: withSaved(order),
			hidden: shown
				? layout.hidden.filter((item) => item !== id)
				: [...layout.hidden, id],
		});

	return (
		<Sheet
			isOpen={props.isOpen}
			onClose={props.onClose}
			title="Personnaliser l’accueil"
			snapPoints={["85%"]}
		>
			<View className="gap-4">
				<Text className="text-sm text-muted">
					Ce que tu as à faire maintenant et les points de vigilance restent
					toujours en haut. Le reste s’affiche dans cet ordre, quand il y a
					quelque chose à montrer.
				</Text>
				<View className="rounded-2xl bg-surface px-4">
					{order.map((id, index) => {
						const widget = widgetOf(id);
						const shown = !layout.hidden.includes(id);
						const available = widget.isAvailable(props.ctx);
						return (
							<View
								key={id}
								className={cn(
									"flex-row items-center gap-3 py-3",
									index > 0 && "border-t border-border",
								)}
							>
								<View className="flex-row gap-1.5">
									<MoveButton
										direction="up"
										label={`Monter ${widget.title}`}
										isDisabled={index === 0}
										onPress={() => move(id, -1)}
									/>
									<MoveButton
										direction="down"
										label={`Descendre ${widget.title}`}
										isDisabled={index === order.length - 1}
										onPress={() => move(id, 1)}
									/>
								</View>
								<View className="flex-1 gap-0.5">
									<Text className={cn("text-base", !shown && "text-muted")}>
										{widget.title}
									</Text>
									{!available && (
										<Text className="text-xs text-muted">
											Rien à montrer pour l’instant
										</Text>
									)}
								</View>
								<Host matchContents>
									<Switch
										value={shown}
										onValueChange={(value) => toggle(id, value)}
									/>
								</Host>
							</View>
						);
					})}
				</View>
				<Button
					variant="secondary"
					onPress={() => save.mutate(null)}
					isDisabled={layoutQuery.data?.order === null}
				>
					<Button.Label>Revenir à l’accueil par défaut</Button.Label>
				</Button>
			</View>
		</Sheet>
	);
}
