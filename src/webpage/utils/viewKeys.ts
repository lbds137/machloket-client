// What the phone layout's views over the chat (membersView.ts, searchView.ts) need for a keyboard.

import {Contextmenu} from "../contextmenu.js";
import {ignoreHeldKey} from "./heldKey.js";
import {CLOSING, layerOpen} from "./layers.js";

const press = (event: KeyboardEvent) => {
	if (event.key !== "Enter" && event.key !== " ") return;
	// The click can move the focus to a text box: neither the press nor its repeats are for that.
	event.preventDefault();
	if (event.repeat) return;
	ignoreHeldKey();
	(event.currentTarget as HTMLElement).click();
};

/** Makes an element that isn't a button work as one from the keyboard, or no longer. Its text is its
 * name, unless `label` gives one. */
export function actAsButton(element: HTMLElement | null, on = true, label?: string) {
	if (!element) return;
	if (on) {
		element.setAttribute("role", "button");
		element.tabIndex = 0;
		if (label) element.setAttribute("aria-label", label);
		element.addEventListener("keydown", press);
	} else {
		for (const name of ["role", "tabindex", "aria-label"]) element.removeAttribute(name);
		element.removeEventListener("keydown", press);
	}
}

/** Whether a click came from the keyboard (or a screen reader) and not from a pointer. */
export const fromKeyboard = (event: MouseEvent) => event.detail === 0;

/** Takes what a view covers out of the tab order, or puts it back. */
export function setCovered(selector: string, covered: boolean) {
	for (const element of document.querySelectorAll<HTMLElement>(selector)) element.inert = covered;
}

/** Escape closes the view, unless something over it is open: a dialog gets the key itself, and a menu
 * closes first. */
export function closeOnEscape(isShown: () => boolean, close: () => void) {
	document.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || event.isComposing) return;
			if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
			if (!isShown() || layerOpen()) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.repeat) return;
			ignoreHeldKey();
			const menu = Contextmenu.currentmenu;
			// A menu whose item was picked is gone from the page but still the current one.
			if (menu && menu.isConnected && !menu.matches(CLOSING)) Contextmenu.declareMenu();
			else close();
		},
		// Ahead of the dialogs' own handlers: one that this press closes no longer counts as open after.
		{capture: true},
	);
}
