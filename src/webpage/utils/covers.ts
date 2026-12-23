// What Tab can't reach because something is in front of it. This imports only phoneLayout.ts, so its
// layout listener is there before those of the views, which move the focus.

import {chatInFront, inPhoneLayout, onPhoneLayoutChange} from "./phoneLayout.js";

/** What is out of reach, by what covers it. */
const covers = new Map<string, string>();

/** Takes what a view covers out of the tab order, or puts it back unless something else covers it
 * too. `by` names the view. */
export function setCovered(by: string, selector: string, covered: boolean) {
	if (covered) covers.set(by, selector);
	else covers.delete(by);
	const still = [...covers.values()].join(", ");
	for (const element of document.querySelectorAll<HTMLElement>(selector))
		element.inert = !!still && element.matches(still);
}

/** The phone layout shows the channels or the chat: Tab stays out of the other. */
export function coverHiddenPane() {
	const phone = inPhoneLayout();
	setCovered("the chat", "#servers, .channelflex", phone && chatInFront());
	// Not all of #mainarea: the search view is in there, and can open over the channels.
	setCovered("the channels", ".channelnamediv, #callAndChat", phone && !chatInFront());
}
onPhoneLayoutChange(coverHiddenPane);
