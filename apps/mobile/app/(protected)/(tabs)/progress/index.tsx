import { ProgressSummary } from "@/components/progress-summary";

// The tab, as long as the tab bar shows it. The same content is the screen /summary, over the tabs:
// that is the address to link to, as a hidden tab cannot be opened.
export default function ProgressTab() {
	return <ProgressSummary isTab />;
}
