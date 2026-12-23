// The keyboard's way in and out of the panels that open over the page: the pins, the inbox, a profile.
// One opened by a key press takes the focus, closes on Escape and hands the focus back.

import {Contextmenu} from "../contextmenu.js";
import {ignoreHeldKey} from "./heldKey.js";
import {CLOSING, layerOpen} from "./layers.js";

/** What gets the focus back from each panel that took it. */
const openers = new WeakMap<HTMLElement, () => HTMLElement | null | undefined>();

/** Says what the panel is to a screen reader. */
export function namePanel(panel: HTMLElement, name: string) {
	panel.setAttribute("role", "dialog");
	panel.setAttribute("aria-label", name);
}

/** Moves the focus into a panel a key press opened, unless it has gone elsewhere since. `opener` is
 * asked again when the panel closes, as its element may have been rebuilt by then. */
export function enterPanel(panel: HTMLElement, opener: () => HTMLElement | null | undefined) {
	openers.set(panel, opener);
	// On the document: the focus can leave the panel with Tab while it stays open.
	const onKey = (event: KeyboardEvent) => {
		if (!panel.isConnected || panel.matches(CLOSING)) {
			document.removeEventListener("keydown", onKey, true);
			return;
		}
		// Prevented: a view under the panel has already closed the menu in front with this press.
		if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
		if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || layerOpen()) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.repeat) return;
		ignoreHeldKey();
		if (closeMenuInFront()) return;
		leavePanel(panel);
		panel.remove();
	};
	document.addEventListener("keydown", onKey, true);
	// On the panel, not in it: what is left of this key press must not reach a button or a text box.
	panel.tabIndex = -1;
	const from = opener();
	if (from && !focusStillIn(from)) return;
	panel.focus();
	ignoreHeldKey();
}

/** Call before closing a panel: hands the focus back if it is in there and a key press opened it. */
export function leavePanel(panel: HTMLElement) {
	if (panel.contains(document.activeElement)) openers.get(panel)?.()?.focus();
}

/** Closes the menu or panel in front. False if none is open. */
export function closeMenuInFront(): boolean {
	const menu = Contextmenu.currentmenu;
	if (!menu) return false;
	// A menu whose item was picked is gone from the page but still the current one.
	const open = menu.isConnected && !menu.matches(CLOSING);
	if (open) leavePanel(menu);
	Contextmenu.declareMenu();
	return open;
}

/** Whether the focus is still in `place`, or was lost as something there went away: it hasn't moved on
 * to anything else since. */
export function focusStillIn(place: HTMLElement) {
	const active = document.activeElement;
	return !active || active === document.body || place.contains(active);
}

/** Call once a message opened by a key press shows: the focus goes from the list it was in to the
 * message box or, where the channel has none to write in, to the first of `otherwise` (by id) that
 * takes it. */
export function focusMessageBox(list: HTMLElement, ...otherwise: string[]) {
	if (!focusStillIn(list)) return;
	for (const id of ["typebox", ...otherwise]) {
		const element = document.getElementById(id);
		element?.focus({preventScroll: true});
		if (element && document.activeElement === element) return;
	}
}
