/** A page or dialog on its way out. */
export const CLOSING = ".removeElm, .bgRemove";

/** Whether a dialog, settings or a picture viewer covers the page. Menus, pickers and popouts
 * don't count: the chat stays in use beside them. */
export function layerOpen(): boolean {
	return document.querySelector(`.background:not(${CLOSING})`) !== null;
}
