// The header above the channel list, which holds the open server's name and opens its menu.

// Joins the contextmenu.ts <-> panelFocus.ts cycle: do not use Contextmenu while this module loads.
import {Contextmenu} from "../contextmenu.js";
import {actAsButton} from "./viewKeys.js";

/** Makes the header the button for the open server's menu, or plain text where no server is open. */
export function setServerHeader(
	openMenu?: (header: HTMLElement, event: MouseEvent) => HTMLElement | void,
) {
	const header = document.getElementById("servertd");
	if (!header) return;
	actAsButton(header, !!openMenu);
	if (openMenu) {
		let openMenuElm: HTMLElement | undefined;
		header.setAttribute("aria-haspopup", "dialog");
		header.setAttribute("aria-expanded", "false");
		header.style.setProperty("cursor", "pointer");
		const onClick = (event: MouseEvent) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			const menu = openMenu(header, event);
			if (menu) {
				openMenuElm = menu;
				header.setAttribute("aria-expanded", "true");
				Contextmenu.onClose(menu, () => {
					if (header.onclick === onClick && openMenuElm === menu) {
						openMenuElm = undefined;
						header.setAttribute("aria-expanded", "false");
					}
				});
			}
		};
		header.onclick = onClick;
	} else {
		header.removeAttribute("aria-haspopup");
		header.removeAttribute("aria-expanded");
		header.style.removeProperty("cursor");
		header.onclick = null;
	}
}
