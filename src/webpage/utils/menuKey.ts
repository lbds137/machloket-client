let menuKeyLast = false;
window.addEventListener(
	"keydown",
	(event) => {
		menuKeyLast = event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
	},
	true,
);
window.addEventListener("pointerdown", () => (menuKeyLast = false), true);

/** Whether the contextmenu event being handled came from the menu key or Shift+F10. The press before it
 * tells: in Chromium a long touch gives the event the same button (-1) as the key. */
export const fromMenuKey = () => menuKeyLast;
