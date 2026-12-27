// The keyboard's way in and out of the panels that open over the page: the pins, the inbox, a profile.
// One opened by a key press takes the focus, closes on Escape and hands the focus back.

// contextmenu.ts imports this file too: neither may use the other while it loads.
import {Contextmenu} from "../contextmenu.js";
import {ignoreHeldKey} from "./heldKey.js";
import {CLOSING, openLayers} from "./layers.js";

/** What gets the focus back from each panel that took it. */
const openers = new WeakMap<HTMLElement, () => HTMLElement | null | undefined>();

/** Removes a panel's capture keydown listener when it closes. */
const cleanups = new WeakMap<HTMLElement, () => void>();

/** Says what the panel is to a screen reader. */
export function namePanel(panel: HTMLElement, name: string | {labelledBy: string}) {
	panel.setAttribute("role", "dialog");
	if (typeof name === "string") {
		panel.setAttribute("aria-label", name);
		panel.removeAttribute("aria-labelledby");
	} else {
		panel.setAttribute("aria-labelledby", name.labelledBy);
		panel.removeAttribute("aria-label");
	}
}

/** Moves the focus into a panel a key press opened, unless it has gone elsewhere since. `opener` is
 * asked again when the panel closes, as its element may have been rebuilt by then. `from`: where the
 * key was pressed, if not on the opener. */
export function enterPanel(
	panel: HTMLElement,
	opener: () => HTMLElement | null | undefined,
	from = opener(),
) {
	cleanups.get(panel)?.();
	openers.set(panel, opener);
	// A menu can open over settings or a dialog: only what covers the menu too gets the key first.
	const under = new Set(openLayers());
	const covered = () => openLayers().some((layer) => !under.has(layer));
	const stop = () => {
		document.removeEventListener("keydown", onKey, true);
		if (cleanups.get(panel) === stop) cleanups.delete(panel);
	};
	// On the document: the focus can leave the panel with Tab while it stays open.
	const onKey = (event: KeyboardEvent) => {
		if (!panel.isConnected || panel.matches(CLOSING)) {
			stop();
			return;
		}
		// Prevented: a view under the panel has already closed the menu in front with this press.
		if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
		if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || covered()) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.repeat) return;
		ignoreHeldKey();
		if (closeMenuInFront()) return;
		leavePanel(panel);
		panel.remove();
	};
	cleanups.set(panel, stop);
	document.addEventListener("keydown", onKey, true);
	// On the panel, not in it: what is left of this key press must not reach a button or a text box.
	panel.tabIndex = -1;
	if (from && !focusStillIn(from)) return;
	panel.focus();
	ignoreHeldKey();
}

/** Moves the focus into a panel a key press opened on `from`, without naming it.
 * `rebuilt` finds the element that has taken the place of `from` by the time the panel closes;
 * `otherwise`, what gets the focus if neither that nor what opened the panel `from` was in is there. */
export function enterFromTrigger(
	panel: HTMLElement,
	from: HTMLElement,
	rebuilt?: () => HTMLElement | null | undefined,
	otherwise?: () => HTMLElement | null | undefined,
) {
	// Opening the panel closes a panel `from` was in, such as the pins: what opened that is next.
	let parent = from.parentElement;
	while (parent && !openers.has(parent)) parent = parent.parentElement;
	const outer = parent && openers.get(parent);
	const gone = () => !from.isConnected || from.closest(CLOSING);
	enterPanel(panel, () => (gone() ? (rebuilt?.() ?? outer?.() ?? otherwise?.()) : from), from);
}

/** Moves the focus into a context menu a key press opened on `from`, and names the menu after it.
 * `rebuilt` finds the element that has taken the place of `from` by the time the menu closes;
 * `otherwise`, what gets the focus if neither that nor what opened the panel `from` was in is there. */
export function enterMenu(
	menu: HTMLElement,
	from: HTMLElement,
	rebuilt?: () => HTMLElement | null | undefined,
	otherwise?: () => HTMLElement | null | undefined,
) {
	const name = from.getAttribute("aria-label") || from.textContent?.replace(/\s+/g, " ").trim();
	if (name) {
		// A pinned message is named by all it says. Whole characters: an emoji can be several units.
		const letters = Array.from(new Intl.Segmenter().segment(name), ({segment}) => segment);
		namePanel(menu, letters.length > 80 ? letters.slice(0, 80).join("") + "…" : name);
	}
	enterFromTrigger(menu, from, rebuilt, otherwise);
}

/** Records what opened a panel that didn't take focus on open (e.g. a mouse click), so a menu
 * opened by key inside it still has somewhere to return focus once the panel closes. */
export function notePanelOpener(panel: HTMLElement, opener: () => HTMLElement | null | undefined) {
	openers.set(panel, opener);
}

/** Detaches a panel's Escape keydown listener without moving focus. */
export function stopPanel(panel: HTMLElement) {
	cleanups.get(panel)?.();
}

/** Call before closing a panel: hands the focus back if it is in there and a key press opened it. */
export function leavePanel(panel: HTMLElement, options?: FocusOptions) {
	stopPanel(panel);
	if (panel.contains(document.activeElement)) openers.get(panel)?.()?.focus(options);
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
