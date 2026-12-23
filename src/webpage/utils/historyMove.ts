/* A view that Back closes (membersView.ts, searchView.ts) keeps a marker entry of its own in the
 * browser's history. A move that lands on one goes on to the next entry, the way it was going. */

/** Not in every browser. Without it every move counts as Back. */
const navigation = (window as {navigation?: Navigation}).navigation;

/** The entry the last move or push left. */
let left: NavigationHistoryEntry | undefined;
// Comes before the move's popstate.
navigation?.addEventListener("currententrychange", (event) => (left = event.from));

/** Leaves the marker entry just landed on. With nothing after it, Forward goes back below it. */
export function passMarker() {
	const now = navigation?.currentEntry;
	const wentForward = !!now && !!left && left.index !== -1 && now.index > left.index;
	if (wentForward && navigation?.canGoForward) history.forward();
	else history.back();
}
