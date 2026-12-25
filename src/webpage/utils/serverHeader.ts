// The header above the channel list, which holds the open server's name and opens its menu.

import {Contextmenu} from "../contextmenu.js";
import {actAsButton} from "./viewKeys.js";

let openMenuElm: HTMLElement | undefined;

/** Makes the header the button for the open server's menu, or plain text where no server is open. */
export function setServerHeader(
	openMenu?: (header: HTMLElement, event: MouseEvent) => HTMLElement | void,
) {
	const header = document.getElementById("servertd");
	if (!header) return;
	openMenuElm = undefined;
	actAsButton(header, !!openMenu);
	if (openMenu) {
		header.setAttribute("aria-haspopup", "dialog");
		header.setAttribute("aria-expanded", "false");
		header.style.setProperty("cursor", "pointer");
		header.onclick = (event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			const menu = openMenu(header, event);
			if (menu) {
				openMenuElm = menu;
				header.setAttribute("aria-expanded", "true");
				Contextmenu.onClose(menu, () => {
					if (openMenuElm === menu) {
						openMenuElm = undefined;
						if (header.hasAttribute("aria-expanded")) {
							header.setAttribute("aria-expanded", "false");
						}
					}
				});
			}
		};
	} else {
		header.removeAttribute("aria-haspopup");
		header.removeAttribute("aria-expanded");
		header.style.removeProperty("cursor");
		header.onclick = null;
	}
}
