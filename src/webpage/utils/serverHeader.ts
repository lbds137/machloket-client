// The header above the channel list, which holds the open server's name and opens its menu.

import {actAsButton} from "./viewKeys.js";

/** Makes the header the button for the open server's menu, or plain text where no server is open. */
export function setServerHeader(openMenu?: (header: HTMLElement, event: MouseEvent) => void) {
	const header = document.getElementById("servertd");
	if (!header) return;
	actAsButton(header, !!openMenu);
	if (openMenu) {
		header.setAttribute("aria-haspopup", "dialog");
		header.style.setProperty("cursor", "pointer");
		header.onclick = (event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			openMenu(header, event);
		};
	} else {
		header.removeAttribute("aria-haspopup");
		header.style.removeProperty("cursor");
		header.onclick = null;
	}
}
