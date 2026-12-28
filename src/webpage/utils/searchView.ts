// The phone layout's search is its own full-screen view, on Discord's app model (tracker 18b): the
// header magnifier opens it, and the view owns its whole surface — a back arrow and the input
// in a row of its own, results below — instead of an input squeezed over the channel header
// whose only dismissals were a toggle nobody found. The back arrow, Android back, Escape and
// a right swipe close it. The members view keeps its below-header slide-over (9c); the two share the
// side panel and this panel's swipe machinery, and only one is ever open — opening either
// closes the other.

import {I18n} from "../i18n.js";
import {handOffMembersView, setBeforeMembersOpen} from "./membersView.js";
import {installOverlaySwipe} from "./drawerSwipe.js";
import {passMarker} from "./historyMove.js";
import {setCovered, setSidePanelOpen} from "./covers.js";
import {focusMessageBox} from "./panelFocus.js";
import {chatInFront, inPhoneLayout, onPhoneLayoutChange} from "./phoneLayout.js";
import {actAsButton, closeOnEscape, focusOpenChannel, fromKeyboard} from "./viewKeys.js";

/** What the view needs from its installer (index.ts): resetting the query touches the MarkDown
 * instance and the header's magnifier/✕ state, which live in the entry's closure. */
export type SearchViewDeps = {
	/** Empties the query and restores the header's magnifier state (no search runs). */
	onQueryClear(): void;
	/** The empty-query teardown: restores the sidebar's rest state (searching=false, member
	 * list rebuilt) exactly as the desktop ✕ does. */
	mSearch(query: string): void;
};

/** The class the search flow (localuser.mSearch) puts on each result it renders: the rows are
 * dupe builds (buildhtml(_, true)), which never get .messagediv, so the result-tap close keys
 * on this instead. */
export const SEARCH_RESULT_CLASS = "searchViewResult";

/** Wires click/Enter activation on a rendered search result row: hides the search panel,
 * runs the jump handler, and moves keyboard focus to the composer (or back to the search box). */
export function wireSearchResultActivation(
	html: HTMLElement,
	sideDiv: HTMLElement,
	sideContainDiv: HTMLElement,
	onActivate: () => Promise<void>,
) {
	html.addEventListener("click", async (event) => {
		try {
			sideContainDiv.classList.add("hideSearchDiv");
			await onActivate();
		} catch (e) {
			console.error(e);
		}
		if (fromKeyboard(event)) focusMessageBox(sideDiv, "searchBox", "searchX");
	});
}

let installed = false;
let suppressPop = false;
/** A marker entry is being skipped: the pop landing past it is real navigation. */
let skipLanding = false;
/** #page; the class is the one writer of this view. */
let page: HTMLElement | null = null;
let deps: SearchViewDeps | null = null;
/** The slide-out's class drop, held until the transition has played (removing it sooner
 * teleports the panel mid-animation); cleared if the view reopens inside the window. */
let closeTimer: ReturnType<typeof setTimeout> | undefined;

/** The view's logical state. The #page class is ANIMATION state: it stays up through the
 * slide-out so the panel glides, so it must not answer "is the view open" — a back press
 * inside the close window would be eaten as the view's own instead of navigating (the
 * result-tap test's find). */
let viewOpen = false;

const CLOSE_MS = 300;

function searchOpen() {
	return viewOpen;
}

/** Everything in #page but the panel the view shows in. */
const COVERED = "#servers, .channelflex, .channelnamediv, #callAndChat";

/** Where style.css folds the header's search box into its icon. */
const foldedQuery = window.matchMedia("(max-width: 1000px)");

/** The header's icon is a button where it does something the box beside it can't: it opens a folded
 * box, or the view, and clears the text. */
export function updateMagnifier() {
	const icon = document.getElementById("searchX");
	const clears = !inPhoneLayout() && !!icon?.classList.contains("svg-plainx");
	const label = clears ? I18n.settings.clear() : I18n.search.search();
	actAsButton(icon, clears || foldedQuery.matches, label);
}
foldedQuery.addEventListener("change", updateMagnifier);

/** A button for the view's row, split as the header's are: a padded target with the .svgicon glyph
 * inside, which fills its container and masks away a focus ring of its own. */
function rowButton(className: string, icon: string, label: string) {
	const button = document.createElement("span");
	button.classList.add(className);
	const glyph = document.createElement("span");
	glyph.classList.add("svgicon", icon);
	button.append(glyph);
	actAsButton(button, true, label);
	return button;
}

/** Closes the view and puts the focus back on what opened it. */
function closeFromKeyboard() {
	setSearchOpen(false);
	if (chatInFront()) document.getElementById("searchX")?.focus();
	else focusOpenChannel();
}

/** Whether the history entry now current is the one this view pushed when it opened. */
function backEntryIsOurs() {
	return (history.state as {machloketSearchView?: boolean} | null)?.machloketSearchView === true;
}

/** Ends an in-flight slide-out immediately, dropping its animation classes. */
export function finishSearchClose() {
	if (!closeTimer) return;
	clearTimeout(closeTimer);
	closeTimer = undefined;
	page?.classList.remove("mobileSearchOpen");
	const sideContainDiv = document.getElementById("sideContainDiv");
	sideContainDiv?.classList.remove("searchViewClosing");
	sideContainDiv?.classList.remove("hideSearchDiv");
}

/** The view's DOM, resting: the input back in the channel header, the row gone, the panel slid
 * out. No history operations — the caller decides whether the marker entry is consumed (a UI
 * close), left on top (a result tap into the same channel, which pushes nothing), or buried
 * under a navigation (which then closes through closeSearchOnNavigation). A stale marker is
 * transparent to Back and Forward: consumeSearchPop skips past it.
 *
 * Safe to run twice; opening while a slide-out is still under way cancels its class drop. */
function teardown() {
	if (!installed) return;
	viewOpen = false;
	setCovered("search", COVERED, false);
	updateMagnifier();
	// Clear any earlier timer inline rather than calling finishSearchClose(), which would drop
	// mobileSearchOpen and un-inert #sideContainDiv instead of starting this slide-out.
	if (closeTimer) {
		clearTimeout(closeTimer);
		closeTimer = undefined;
	}
	const sideContainDiv = document.getElementById("sideContainDiv");
	// The input must be home in the header before the panel slides away, or it visibly rides
	// the panel out.
	boxToHeader(document.getElementById("searchBox"));
	deps?.onQueryClear();
	deps?.mSearch("");
	// The slide-out rides a class the SEARCH FLOW never touches: hideSearchDiv is stripped
	// by the flow itself twice over — synchronously by mSearch("")'s empty branch and again
	// ~100ms later by the debounced member-list rebuild (localuser's listque setTimeout) —
	// so riding the close on it let the async strip cancel the slide-out mid-window and the
	// panel sat revealed over the header (the review's blocker, round 2: reorder alone
	// couldn't beat the async strip). searchViewClosing just fails the reveal selector.
	sideContainDiv?.classList.add("searchViewClosing");
	// Keep Tab out of the closed side panel in phone layout (through and beyond the 300 ms
	// CSS visibility transition, which can outlive closeTimer in WebKit).
	setSidePanelOpen("search", false);
	// Only after the panel has slid out does the fixed-overlay geometry (and the class the
	// rest of the app keys on) go; until then the transition plays on the same properties.
	closeTimer = setTimeout(finishSearchClose, CLOSE_MS);
}

/** Puts the input back in the channel header, which it leaves for the view's row, and drops the row. */
function boxToHeader(searchBox: HTMLElement | null) {
	if (searchBox && !searchBox.parentElement?.classList.contains("searchMeta")) {
		const searchX = document.getElementById("searchX");
		searchX?.parentElement?.insertBefore(searchBox, searchX);
	}
	document.querySelector("#sideContainDiv .searchViewRow")?.remove();
}

// A search under way outlives a change of layout: it moves between this view and the header, where a
// wide window has room for it.
onPhoneLayoutChange((phone) => {
	const searchBox = document.getElementById("searchBox");
	if (!installed || !searchBox) return;
	const typing = searchBox === document.activeElement;
	updateMagnifier();
	if (phone) {
		const panel = document.getElementById("sideContainDiv")?.classList;
		// Opening a result ends a search in this view, so one that did so in the wide window ends here.
		const resultOpened = !!panel?.contains("hideSearchDiv");
		const resultsShown = !!panel?.contains("searchDiv");
		const underWay = typing || resultsShown || !!searchBox.textContent;
		if (underWay && !resultOpened) setSearchOpen(true, typing);
		else deps?.onQueryClear();
		if (resultOpened) deps?.mSearch("");
	} else {
		finishSearchClose();
		if (searchOpen()) {
			consumeOwnEntry();
			viewOpen = false;
			setCovered("search", COVERED, false);
			setSidePanelOpen("search", false);
			page?.classList.remove("mobileSearchOpen");
			boxToHeader(searchBox);
			const unfolded = typing || !!searchBox.textContent;
			searchBox.parentElement?.classList.toggle("searching", unfolded);
			if (typing) searchBox.focus();
			// Results kept with their text deleted: the header has no button to close them with.
			if (!searchBox.textContent) deps?.mSearch("");
		}
	}
});

/** Takes our history entry off again; consumeSearchPop swallows the popstate that causes. When a
 * navigation has pushed above the marker, the entry is no longer ours and the marker stays buried —
 * transparent to both via consumeSearchPop's skip rule. */
function consumeOwnEntry() {
	if (suppressPop || !backEntryIsOurs()) return;
	suppressPop = true;
	history.back();
}

function setSearchOpen(open: boolean, focus = true) {
	if (!page) return;
	if (open) {
		// A slide-out is still under way (the class is up, the panel mid-fade): finish it at
		// once so this open starts from the rested state instead of dead-ending on the guard
		// and being closed by the timer a moment later.
		finishSearchClose();
	}
	if (open === searchOpen()) return;
	if (open) {
		// The members view shares this panel and is reachable under this view's own trigger
		// (the header stays tappable while members is open); only one of them may show. It
		// hands over without a traversal, and its marker, when current, becomes ours.
		const tookMembersEntry = handOffMembersView();
		const sideContainDiv = document.getElementById("sideContainDiv");
		if (!sideContainDiv) return;
		// Search-panel residue would keep the reveal selector from matching (hideSearchDiv
		// from a result tap, searchViewClosing from an interrupted close).
		sideContainDiv.classList.remove("hideSearchDiv");
		sideContainDiv.classList.remove("searchViewClosing");
		const searchBox = document.getElementById("searchBox");
		if (!searchBox) return;
		const row = document.createElement("div");
		row.classList.add("flexltr", "searchViewRow");
		const back = rowButton("searchBack", "svg-category", I18n.search.back());
		back.onclick = (event) => (fromKeyboard(event) ? closeFromKeyboard() : setSearchOpen(false));
		const clear = rowButton("searchClear", "svg-plainx", I18n.settings.clear());
		clear.onclick = (event) => {
			deps?.onQueryClear();
			// The button hides with the text gone.
			if (fromKeyboard(event)) searchBox.focus();
		};
		// Moved here with a search in it, the box keeps its clear button.
		searchBox.parentElement?.classList.remove("searching");
		row.classList.toggle("searching", !!searchBox.textContent);
		row.append(back, searchBox, clear);
		sideContainDiv.prepend(row);
		// Android back then closes the view instead of leaving the channel (the entry below
		// is the channel view already on screen, so popping to it changes nothing) — unless
		// a stale marker from a same-channel result tap is current, which is REUSED: pushing
		// a second marker above it made two adjacent markers, and the back that skipped the
		// upper one handed the lower to goToState, which only understands channel states —
		// a TypeError and a dead press (the review's blocker). consumeSearchPop's skip rule
		// is the backstop for any adjacency that still slips through.
		if (tookMembersEntry) {
			history.replaceState({machloketSearchView: true}, "", location.href);
		} else if (!suppressPop && !backEntryIsOurs()) {
			history.pushState({machloketSearchView: true}, "", location.href);
		}
		page.classList.add("mobileSearchOpen");
		viewOpen = true;
		setCovered("search", COVERED, true);
		setSidePanelOpen("search", true);
		updateMagnifier();
		// Discord's app opens the keyboard with the search; the input is the point of the view.
		if (focus) searchBox.focus();
	} else {
		consumeOwnEntry();
		teardown();
	}
}

/**
 * The entry's popstate handler runs this after the members view's guard: true when that pop
 * was this view's to take (closing it on Android back, skipping its bookkeeping entry, or
 * swallowing the pop a UI close triggered) and channel navigation stands down; false lets
 * navigation proceed.
 *
 * The marker can sit on top with the view already closed (a result tap into the same channel
 * pushes nothing) or between channel entries (navigation pushed above it while it was open);
 * in both a landing on it skips straight past — one press, one visible result.
 */
export function consumeSearchPop(): boolean {
	if (suppressPop) {
		suppressPop = false;
		// Reopened while the prior close's history.back() was still in flight: re-seat our
		// marker above the landed channel entry so Android back closes the view cleanly
		// without stepping past that channel entry.
		if (searchOpen() && !backEntryIsOurs()) {
			history.pushState({machloketSearchView: true}, "", location.href);
		}
		return true;
	}
	if (skipLanding) {
		skipLanding = false;
		// The entry a skip landed on can itself be one of our markers (adjacent markers —
		// prevented at the source by the open path's marker reuse; this is the backstop):
		// skipping only the upper one would hand the lower to channel navigation, which
		// dies on the marker state. Skip chained markers in one press.
		if (backEntryIsOurs()) {
			skipLanding = true;
			passMarker();
			return true;
		}
		return false;
	}
	if (backEntryIsOurs()) {
		if (searchOpen()) teardown();
		skipLanding = true;
		passMarker();
		return true;
	}
	if (installed && searchOpen()) {
		// Android back with the view open and our entry below the current one: this pop
		// walks the navigation stacked above the marker; the view closes with it.
		teardown();
		return true;
	}
	return false;
}

/**
 * Discord's app closes its search on any navigation. Called from the channel-load path where
 * it pushes history (addstate) — AFTER the push, like the members view's close (a close whose
 * back() raced the push destroyed the pushed entry; tracker 9c's round-4 blocker).
 */
export function closeSearchOnNavigation() {
	if (searchOpen()) setSearchOpen(false);
}

closeOnEscape(searchOpen, closeFromKeyboard);
setBeforeMembersOpen(finishSearchClose);

export function installSearchView(pageEl: HTMLElement, viewDeps: SearchViewDeps) {
	finishSearchClose();
	page = pageEl;
	deps = viewDeps;
	installed = true;
	// Installing re-derives the rested state (the #page class is animation state and may
	// linger; the logical state must not).
	viewOpen = false;
	setSidePanelOpen("search", false);
	updateMagnifier();

	// The header magnifier opens the view instead of expanding an input over the channel
	// name (the pre-18b mess). The intercept sits on .searchMeta in the CAPTURE phase: at the
	// target itself, capture and bubble listeners run in registration order, and the entry's
	// own handler (index.ts) is registered first — only an ancestor's capture reliably runs
	// ahead of it. stopPropagation keeps the entry's handler from expanding the header input.
	// No open-guard here: while the view is up this element is covered by the fixed panel,
	// and a tap during a slide-out (the class still present) is a reopen, which
	// setSearchOpen cancels the close for.
	document.querySelector(".searchMeta")?.addEventListener(
		"click",
		(event) => {
			// A wide window has room for the input in the header.
			if (!inPhoneLayout()) return;
			event.preventDefault();
			event.stopPropagation();
			setSearchOpen(true);
		},
		{capture: true},
	);

	// A search result jumps to its message; the search flow's own handler runs the jump (and
	// hides the panel), but the view's DOM and state come down here first — without a history
	// operation, because a jump inside the same channel pushes nothing (channel.focus skips
	// the push when the channel doesn't change) and a cross-channel push must land above the
	// marker, not below a back() racing it.
	document.getElementById("sideDiv")?.addEventListener(
		"click",
		(event) => {
			if (!searchOpen()) return;
			if ((event.target as HTMLElement).closest("." + SEARCH_RESULT_CLASS)) teardown();
		},
		{capture: true},
	);

	installOverlaySwipe(pageEl, {
		isShown: searchOpen,
		hide: () => setSearchOpen(false),
		panel: () => document.getElementById("sideContainDiv"),
	});
}
