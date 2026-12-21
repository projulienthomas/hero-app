import { Redirect } from "expo-router";

// The history of the sessions was a tab of its own: a link to `/sessions` opens it in Progrès
export default function SessionsRedirect() {
	return (
		<Redirect href={{ pathname: "/progress", params: { view: "sessions" } }} />
	);
}
