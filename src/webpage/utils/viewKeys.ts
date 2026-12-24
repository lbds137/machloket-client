// What the page's own rows and the phone layout's views over the chat (membersView.ts, searchView.ts)
// need for a keyboard.

import {I18n} from "../i18n.js";
import {ignoreHeldKey} from "./heldKey.js";
import {layerOpen} from "./layers.js";
import {closeMenuInFront} from "./panelFocus.js";

const press = (event: KeyboardEvent) => {
	if (event.key !== "Enter" && event.key !== " ") return;
	// A link or button inside answers for itself.
	if (event.target !== event.currentTarget) return;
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

/** What an icon with a mention count on it is called. */
export const nameWithMentions = (name: string, mentions: number) =>
	mentions ? `${name}, ${I18n.inbox.mentionCount(String(mentions))}` : name;

/** An icon button at the end of a heading in the channel list. */
export function headerButton(name: string, iconClass: string): HTMLButtonElement {
	const button = document.createElement("button");
	button.type = "button";
	button.classList.add("headerIconBtn");
	button.setAttribute("aria-label", name);
	const icon = document.createElement("span");
	icon.classList.add("svgicon", iconClass);
	button.append(icon);
	return button;
}

/** The plus at the end of a heading in the channel list. */
export function plusButton(name: string): HTMLButtonElement {
	const button = headerButton(name, "svg-plus");
	button.classList.add("addchannel");
	return button;
}

const openRow = (event: KeyboardEvent) => {
	if (event.key === "Enter") press(event);
};

/** Makes a row that holds links and buttons of its own a stop for Tab, opened by Enter. As a button it
 * would hide those from a screen reader. */
export function actAsRow(row: HTMLElement, role: "article" | "group", label: string) {
	row.setAttribute("role", role);
	row.setAttribute("aria-label", label);
	row.tabIndex = 0;
	row.addEventListener("keydown", openRow);
}

/** Whether a click came from the keyboard (or a screen reader) and not from a pointer. */
export const fromKeyboard = (event: MouseEvent) => event.detail === 0;

/** Puts the focus on the open channel's row in the channel list, on its category if that is closed,
 * or on the first row. */
export function focusOpenChannel() {
	const rows = "button, [role=button]";
	const open = document.querySelector("#channels .viewChannel");
	const category = open?.closest(".channels[inert]")?.parentElement;
	const row = !category && open?.matches(rows) ? open : (category ?? open)?.querySelector(rows);
	const target = row ?? document.querySelector(`#channels :is(${rows})`);
	(target as HTMLElement | null)?.focus();
}

/** Escape closes the view, unless something over it is open: a dialog gets the key itself, and a menu
 * closes first. */
export function closeOnEscape(isShown: () => boolean, close: () => void) {
	document.addEventListener(
		"keydown",
		(event) => {
			// Prevented: something else has already closed with this press.
			if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
			if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
			if (!isShown() || layerOpen()) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.repeat) return;
			ignoreHeldKey();
			if (!closeMenuInFront()) close();
		},
		// Ahead of the dialogs' own handlers: one that this press closes no longer counts as open after.
		{capture: true},
	);
}
