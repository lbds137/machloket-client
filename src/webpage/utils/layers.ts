/** A page or dialog on its way out. */
export const CLOSING = ".removeElm, .bgRemove";

/** The dialogs, settings and picture viewers that cover the page. Menus, pickers and popouts
 * don't count: the chat stays in use beside them. */
export const openLayers = () => [
	...document.querySelectorAll<HTMLElement>(`.background:not(${CLOSING})`),
];

export const layerOpen = () => openLayers().length > 0;
