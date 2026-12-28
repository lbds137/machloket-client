// The phone layout's member list is a transient view over the chat, on Discord's app model (tracker
// 9c): tapping the channel name opens it, the header's left icon is its back arrow while
// it is up, Android back, Escape and a right swipe close it, and a second right swipe — with the
// view gone — is the drawer's. The desktop layout keeps its own switch (#memberlisttoggle, a
// persisted preference); in the phone layout that is unchecked and the #page class is the
// one writer of this view.

import {I18n} from "../i18n.js";
import {installOverlaySwipe} from "./drawerSwipe.js";
import {passMarker} from "./historyMove.js";
import {setCovered, setSidePanelOpen} from "./covers.js";
import {inPhoneLayout, onPhoneLayoutChange} from "./phoneLayout.js";
import {actAsButton, closeOnEscape, fromKeyboard} from "./viewKeys.js";

let installed = false;
let suppressPop = false;
/** A marker entry is being skipped: the pop landing past it is real navigation. */
let skipLanding = false;
let page: HTMLElement | null = null;
const beforeMembersOpen = new Set<() => void>();

/** Registers a hook run just before the members view opens (e.g. ending an in-flight search
 * slide-out on the shared panel) without introducing a membersView <-> searchView import cycle.
 * Returns an unsubscribe callback. */
export function setBeforeMembersOpen(fn: () => void): () => void {
	beforeMembersOpen.add(fn);
	return () => {
		beforeMembersOpen.delete(fn);
	};
}

function membersOpen() {
	return page?.classList.contains("mobileMembersOpen") ?? false;
}

/** Whether the history entry now current is the one this view pushed when it opened. */
function backEntryIsOurs() {
	return (history.state as {machloketMembersView?: boolean} | null)?.machloketMembersView === true;
}

/** Shows or hides the view itself, without its history entry. */
function showMembers(open: boolean) {
	page?.classList.toggle("mobileMembersOpen", open);
	setCovered("members", "#callAndChat", open);
	setSidePanelOpen("members", open);
	updateTitle();
}

/** The channel's name is a button in the phone layout only. */
function updateTitle() {
	const name = document.getElementById("channelname");
	const phone = inPhoneLayout();
	actAsButton(name, phone);
	if (phone) name?.setAttribute("aria-expanded", String(membersOpen()));
	else name?.removeAttribute("aria-expanded");
}

function setMembersOpen(open: boolean) {
	if (!page || open === membersOpen()) return;
	if (open) {
		// Finish any in-flight search slide-out so its closing class and inert cover don't linger
		// over the shared panel.
		for (const fn of beforeMembersOpen) fn();
		// Search-panel residue on the shared container would keep the slide-in selector
		// (`:not(.hideSearchDiv)`) from matching; opening the view explicitly clears it.
		document.getElementById("sideContainDiv")?.classList.remove("hideSearchDiv");
		// Android back then closes the view instead of leaving the channel (the entry below
		// is the channel view already on screen, so popping to it changes nothing) — unless
		// a stale marker is already current (reused without stacking a second adjacent marker)
		// or a prior close's history.back() is still in flight (consumeMembersPop re-seats a
		// fresh marker once that traversal lands).
		if (!suppressPop && !backEntryIsOurs()) {
			history.pushState({machloketMembersView: true}, "", location.href);
		}
	} else if (!suppressPop && backEntryIsOurs()) {
		// Consume our own entry; the popstate it triggers is swallowed in consumeMembersPop.
		suppressPop = true;
		history.back();
	}
	showMembers(open);
}

/**
 * The entry's popstate handler runs this first: true when that pop was this view's to take
 * (closing it on Android back, skipping its bookkeeping entry, or swallowing the pop a UI
 * close triggered) and channel navigation stands down; false lets navigation proceed.
 *
 * The marker entry can sit BETWEEN channel entries — navigation pushes above it while the
 * view stays open — so a pop landing on it skips straight past (the next pop then navigates,
 * one press, one visible result) rather than counting as a dead press.
 */
export function consumeMembersPop(): boolean {
	if (suppressPop) {
		suppressPop = false;
		// Reopened while the prior close's history.back() was still in flight: re-seat our
		// marker above the landed channel entry so Android back closes the view cleanly
		// without stepping past that channel entry.
		if (membersOpen() && !backEntryIsOurs()) {
			history.pushState({machloketMembersView: true}, "", location.href);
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
		if (membersOpen()) showMembers(false);
		skipLanding = true;
		passMarker();
		return true;
	}
	if (installed && membersOpen()) {
		// Android back with the view open and our entry below the current one: this pop
		// walks the navigation stacked above the marker; the view closes with it.
		showMembers(false);
		return true;
	}
	return false;
}

/**
 * Discord's app closes its member overlay on any navigation. Called from the channel-load
 * path where it pushes history (addstate) — NOT from popstate replays, which walk history
 * the user already backed through and close the view through consumeMembersPop instead.
 */
export function closeMembersOnNavigation() {
	if (membersOpen()) setMembersOpen(false);
}

/**
 * Another view takes the screen from this one (the search view): the view closes WITHOUT a
 * history traversal — a back() queued here would land after the caller's pushState in the
 * same task and pop the caller's entry instead of ours. Returns true when our marker is the
 * current entry, so the caller can take it over (replaceState) as its own.
 */
export function handOffMembersView(): boolean {
	if (!membersOpen()) return false;
	showMembers(false);
	return backEntryIsOurs();
}

onPhoneLayoutChange((phone) => {
	if (!phone) setMembersOpen(false);
	if (installed) updateTitle();
});

closeOnEscape(membersOpen, () => {
	setMembersOpen(false);
	document.getElementById("channelname")?.focus();
});

export function installMembersView(pageEl: HTMLElement) {
	page = pageEl;
	installed = true;
	setSidePanelOpen("members", false);
	updateTitle();

	const channelTitle = document.getElementById("channelTitle");
	channelTitle?.addEventListener("click", (event) => {
		// The topic inside the title keeps its own handler (a Dialog); a tap there is not a
		// request for this view.
		if ((event.target as HTMLElement).closest("#channelTopic")) return;
		// A wide window has the member list beside the chat, with its own switch.
		if (!inPhoneLayout()) return;
		// Tab reaches the chat's header even with the channel list in front of it.
		const toggle = document.getElementById("maintoggle") as HTMLInputElement | null;
		if (toggle && !toggle.checked) return;
		if (!membersOpen()) setMembersOpen(true);
		else if (fromKeyboard(event)) setMembersOpen(false);
	});

	const backArrow = document.getElementById("maintoggleicon");
	actAsButton(backArrow, true, I18n.search.back());
	backArrow?.addEventListener("click", (event) => {
		if (!membersOpen()) return;
		// While the view is up, the header's left icon is its back arrow, not the drawer
		// toggle; preventDefault stops the label from flipping #maintoggle.
		event.preventDefault();
		setMembersOpen(false);
	});

	// The header's other actions (pins, inbox) act on the chat, which this view covers; on
	// Discord's app the overlay owns the screen. A tap on them closes the view first
	// (capture, before their own handlers) and lets the action proceed on the chat. The
	// search view takes the screen over itself (handOffMembersView).
	for (const id of ["pinnedMDiv", "inboxMDiv"]) {
		document.getElementById(id)?.addEventListener(
			"click",
			() => {
				if (membersOpen()) setMembersOpen(false);
			},
			{capture: true},
		);
	}

	installOverlaySwipe(pageEl, {
		isShown: membersOpen,
		hide: () => setMembersOpen(false),
		panel: () => document.getElementById("sideContainDiv"),
	});
}
