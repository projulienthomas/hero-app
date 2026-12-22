import { Button } from "@/components/ui/button";
import { usePrograms } from "@/lib/queries/programs";
import { useStartSession } from "@/lib/session/use-start-session";

// Holds the place of « Fait comme prévu » (branch simple/seance, same name and same prop) until it is
// merged: take that branch's file as is. Until then it opens the routine and records nothing, so that no
// button says « Fait » without writing it.
export function RoutineDone(props: { dayId: string }) {
	const programs = usePrograms();
	const startSession = useStartSession();
	const day = (programs.data ?? [])
		.flatMap((program) => program.program_days)
		.find((item) => item.id === props.dayId);
	if (!day) return null;
	return (
		<Button
			onPress={() => startSession.start({ id: day.id, name: day.name })}
			isPending={startSession.isPending}
			accessibilityLabel={`Commencer ${day.name}`}
		>
			<Button.Label maxFontSizeMultiplier={2}>Commencer</Button.Label>
		</Button>
	);
}
